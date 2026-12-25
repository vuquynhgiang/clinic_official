# Luồng 1: Tiếp đón → Khám → Thu tiền → Quầy dược

**Người đọc:** BA, PO, QA, người mới vào dự án.
**Phạm vi:** các quy trình C3 (phòng chờ), C4 (phiếu khám), C5 (kê toa), D1 (thu tiền và công nợ), D3 (quầy dược) trong bản đồ nghiệp vụ (`EcosystemClinic/docs/nghiep-vu/ban-do-nghiep-vu.md`). Cận lâm sàng (C6) chỉ nhắc ở chỗ nó chặn hoặc cộng tiền vào luồng này.
**Nguồn:** code nhánh `main` của `clinic_official` ngày 2026-12-24, cập nhật theo các quyết định D50–D53 ngày 2026-12-25. Khi tài liệu cũ nói khác, tài liệu này theo code.
**Thuật ngữ:** theo `EcosystemClinic/docs/nghiep-vu/thuat-ngu-va-vai-tro.md`.

---

## Tóm tắt một trang

```text
Lễ tân             Bác sĩ                          Thu ngân              Dược sĩ
───────            ──────                          ────────              ───────
Lấy số  ──► Chờ khám ──► Gọi số ──► Đang khám ──► Hoàn thành phiếu ──► Chờ thu ngân ──► Thu tiền ──► Xong
(tạo phiếu nháp       (khám, kê toa,         (chốt phiếu và toa,                                    │
 cùng lúc)             chỉ định CLS)          KHÔNG trừ kho)                                         │
                                                     │                                               │
                                                     └──────────► Quầy dược: bán thuốc (trừ kho + thu tiền thuốc riêng)
```

Ba điều quan trọng nhất:

1. **Phiếu khám nháp sinh ngay khi lấy số.** Bệnh nhân có số thì đã có phiếu.
2. **Hoàn thành phiếu không trừ kho và không tính tiền thuốc.** Kho chỉ trừ khi dược sĩ bán ở quầy dược. Tiền thuốc thu ở quầy dược, tách hẳn khỏi tiền phiếu khám.
3. **Vị trí của bệnh nhân trên phòng chờ không lưu, mà suy ra** từ số thứ tự, trạng thái phiếu, chỉ định cận lâm sàng và các khoản thu.

---

## Vai trò trong luồng

Quyền mặc định theo `src/server/authz/role-matrix.ts`. Chủ phòng khám có mọi quyền và đổi được quyền của từng vai trò ở tab Vai trò.

| Vai trò | Làm được gì trong luồng | Quyền chính |
|---|---|---|
| Lễ tân | Lấy số vãng lai, ghi nhận bệnh nhân hẹn đã đến, gọi số, hủy số, sắp thứ tự | `queue.manage`, `appointment.manage`, `patient.manage` |
| Bác sĩ | Gọi số, khám, kê toa, chỉ định, hoàn thành phiếu | `queue.manage`, `visit.write`, `visit.complete` |
| Thu ngân | Thu tiền, ghi nợ, thu nợ | `payment.collect` (không có `payment.void`) |
| Dược sĩ | Bán thuốc theo toa | `pharmacy.dispense` |
| Quản lý | Mọi việc trên, thêm mở lại hoặc hủy phiếu, hủy khoản thu, hủy phiếu bán thuốc | thêm `visit.reopen`, `payment.void`, `pharmacy.void` |

Gói thuê bao cũng giới hạn quyền: quầy dược (`pharmacy.dispense`, `pharmacy.void`) cần cờ `ALLOW_INVENTORY`.

---

## C3. Phòng chờ

**Mục đích:** cấp số thứ tự trong ngày và cho mọi người thấy bệnh nhân đang ở chặng nào.

**Điều kiện trước:** bệnh nhân đã có hồ sơ đang hoạt động. Ở ô chọn bệnh nhân có nút "+ Thêm mới" để tạo nhanh hồ sơ.

**Các bước:**

1. **Lấy số**, theo một trong hai cách:
   - **Vãng lai:** lễ tân chọn bệnh nhân rồi bấm lấy số.
   - **Theo lịch hẹn:** lễ tân bấm "Đã đến" trên lịch hẹn. Lịch chuyển sang `ARRIVED` và lý do hẹn được chép sang lý do khám.

   Trong cùng một giao dịch, hệ thống cấp số kế tiếp trong ngày, tạo phiếu khám `DRAFT` có mã và một toa `DRAFT` rỗng, rồi ghi nhật ký.
2. **Gọi số:** thẻ chuyển từ Chờ khám sang Đang khám. Có thể kéo thẻ qua cột hoặc dùng menu ⋯.
3. **Hoàn gọi số** (đưa về Chờ khám) làm được khi phiếu còn nháp và chưa có chỉ định cận lâm sàng nào.
4. **Sắp thứ tự** bằng cách kéo lên xuống trong cột. Cột Xong luôn sắp theo giờ hoàn thành.
5. **Hủy số:** làm được khi số đang chờ hoặc đang khám và phiếu còn nháp. Nếu phiếu chưa ai nhập gì, phiếu nháp cũng bị hủy theo để không để lại phiếu rác.

**Các cột và cách suy ra** (hàm `displayStatus`):

| Cột | Khi nào |
|---|---|
| Chờ khám | Số `WAITING`, phiếu nháp |
| Đang khám | Số `IN_PROGRESS`, phiếu nháp |
| Đang cận lâm sàng | Đang khám và còn chỉ định chưa có kết quả. Chỉ có khi chặng Cận lâm sàng chạy. |
| Chờ thu ngân | Phiếu đã hoàn thành nhưng chưa qua quầy thu ngân. Chỉ có khi bật chặng Thu ngân và không phải Express. |
| Xong | Phiếu đã hoàn thành, và đã qua thu ngân hoặc không có chặng Thu ngân |

"Đã qua thu ngân" nghĩa là có ít nhất một khoản thu thường đang hiệu lực (kể cả ghi nợ 0 đồng), hoặc tiền thu trước đã đủ toàn bộ số phải thu.

**Quy tắc:**
- Một bệnh nhân chỉ có một số đang mở trong ngày. Lấy thêm số bị từ chối, kèm số thứ tự đang có.
- "Đã đến" chỉ áp dụng cho lịch hẹn của hôm nay, đang ở trạng thái `BOOKED`. Hai người bấm cùng lúc thì chỉ cấp một số.
- Lấy số bắt buộc gửi `Idempotency-Key`. Gửi lại cùng khóa nhận lại đúng số cũ.
- "Hôm nay" tính theo giờ phòng khám (`CLINIC_TIME_ZONE`), không theo máy người dùng.

**Ngoại lệ:**
- Còn chỉ định cận lâm sàng chưa có kết quả thì không hủy số được. Phải hủy chỉ định trước.
- Đã thu tiền (kể cả thu trước cận lâm sàng) thì không hủy số được. Phải hủy khoản thu trước.
- Phòng chờ vừa thay đổi trong lúc đang kéo thả: hệ thống báo tải lại, không ghi thứ tự cũ.

**Trạng thái thay đổi:**
- Số thứ tự: `WAITING` → `IN_PROGRESS` (gọi số), → `WAITING` (hoàn gọi), → `CANCELLED` (hủy số).
- Lịch hẹn: `BOOKED` → `ARRIVED` hoặc `NO_SHOW`.

**Màn hình:** Phòng chờ (`/queue`), Lịch hẹn.

---

## C4. Phiếu khám

**Mục đích:** ghi lại lần khám và chốt kết quả.

**Điều kiện trước:** phiếu nháp sinh từ phòng chờ, hoặc tạo trực tiếp ở `/visits/new`. Phiếu tạo trực tiếp không có số thứ tự nên không hiện trên phòng chờ.

**Các bước:**

1. Bác sĩ mở trang phiếu (`/visits/[id]`), bấm Chỉnh sửa và nhập:
   - lý do khám, mô tả bệnh, khám thực thể
   - chẩn đoán (văn bản và các dòng ICD-10), kết luận, lời dặn
   - vị trí cơ thể, cân nặng, hình thức điều trị
   - hẹn tái khám, phí khám
2. Kê toa (xem C5) và chỉ định cận lâm sàng nếu cần. Hai phần này lưu ngay từng thao tác.
3. Bấm **Hoàn thành**, rồi xác nhận. Hệ thống chốt phiếu và toa sang `CONFIRMED` và cấp mã đơn thuốc quốc gia nếu tính năng này bật.
4. Khi cần sửa phiếu đã hoàn thành, người có quyền dùng **Mở lại** để đưa phiếu về nháp. Còn **Hủy** thì hủy hẳn phiếu. Cả hai đều bắt buộc nhập lý do.

**Quy tắc:**
- Chỉ phiếu `DRAFT` mới sửa được.
- Phí khám là số nguyên, không âm, bội số của 1.000.
- **Tiền phải thu của phiếu** = phí khám + tiền các chỉ định cận lâm sàng chưa hủy. Không gồm tiền thuốc, trừ toa theo quy trình cũ (`billed_with_visit = true`). Công thức nằm ở một nơi duy nhất (`visitAmountDue` và view `visit_amounts`).
- Hoàn thành bị chặn khi:
  - còn chỉ định cận lâm sàng `ORDERED` hoặc `IN_PROGRESS`
  - toa có thuốc gần hạn hoặc quá hạn mà chưa tích "Mua ngoài"
  - bật đơn thuốc quốc gia mà bệnh nhân thiếu ngày sinh đầy đủ, hoặc trẻ dưới 72 tháng chưa có người giám hộ (chỉ khi toa có dòng thuốc)
- Hoàn thành bắt buộc gửi `Idempotency-Key`. Gửi lại khóa của một lần hoàn thành đã bị mở lại hoặc hủy thì bị từ chối (409).

**Ngoại lệ:**
- Mở lại hoặc hủy bị chặn khi phiếu có khoản thu đang hiệu lực. Phải hủy khoản thu trước.
- Mở lại hoặc hủy bị chặn khi còn phiếu bán thuốc `ACTIVE`. Phải hủy phiếu bán trước.
- Phiếu hoàn thành theo quy trình cũ (đã trừ kho lúc hoàn thành) khi mở lại hoặc hủy thì được hoàn kho đúng lô đã xuất, và toa chuyển sang cách tính mới.
- Mở lại hoặc hủy làm mã đơn thuốc quốc gia cũ chuyển sang `VOID`. Hoàn thành lại thì cấp mã mới.

**Trạng thái thay đổi:**
- Phiếu: `DRAFT` → `CONFIRMED` (hoàn thành), → `DRAFT` (mở lại), → `CANCELLED` (hủy, chỉ một lần).
- Toa đổi trạng thái cùng với phiếu.

**Màn hình:** Phiếu khám (`/visits`, `/visits/[id]`, `/visits/new`).

---

## C5. Kê toa

**Mục đích:** bác sĩ ghi thuốc cho bệnh nhân. Kê toa chưa phải là bán thuốc.

**Các bước:**
1. Bấm Thêm thuốc và chọn một hoặc nhiều thuốc trong hộp chọn.
2. Nhập số lượng, liều (liều đều hoặc lịch theo buổi), thời điểm uống so với bữa ăn, số ngày dùng, ghi chú.
3. Tích "Mua ngoài" nếu bệnh nhân mua ở nơi khác.

**Quy tắc:**
- Chỉ sửa được khi cả phiếu và toa đều `DRAFT`. Không kê được thuốc đã ngừng sử dụng.
- **Số lượng** đếm theo đơn vị nhỏ nhất và là nguồn duy nhất để tính tiền và trừ kho. Liều chỉ dùng để gợi ý số lượng.
- Mỗi dòng **chụp lại** đơn vị, hệ số quy đổi và đơn giá lúc kê. Sửa dòng mà vẫn giữ thuốc cũ thì giữ nguyên ảnh chụp. Đổi sang thuốc khác thì chụp lại theo thuốc mới.
- Đơn giá luôn lấy từ danh mục thuốc; người kê không đặt được giá (D52). Muốn đổi giá thì sửa danh mục.
- Thuốc có lô còn tồn đã quá hạn, hoặc còn ≤ `EXPIRY_NEAR_DAYS` ngày, thì bắt buộc tích "Mua ngoài". Quy tắc xét mọi lô còn tồn ở mọi vị trí, kể cả khi thuốc còn lô khác hạn xa (chủ phòng khám quyết định ngày 29/11/2026).
- Dòng mua ngoài không tính vào tổng tiền toa và không bán ở quầy dược.
- Tổng tiền toa được tính lại và lưu sau mỗi thay đổi dòng, và khi đọc thì lấy đúng giá trị đã lưu này.

**Màn hình:** tab Toa thuốc trên trang phiếu khám.

---

## D1. Thu tiền và công nợ

**Mục đích:** ghi tiền bệnh nhân trả cho phiếu khám (phí khám và cận lâm sàng) và theo dõi phần nợ.

**Điều kiện trước:**
- Quy trình khám có chặng Thu ngân riêng, **hoặc** là Express (D53). Mẫu Gọn hoặc Đầy đủ đã tắt chặng Thu ngân thì không thu trong hệ thống.
- Phiếu đã hoàn thành. Ngoại lệ duy nhất là thu trước tiền cận lâm sàng, làm trên phiếu còn nháp.

**Các bước:**
1. Thu ngân mở hộp thoại thu tiền: kéo thẻ từ Chờ thu ngân sang Xong (chỉ khi có chặng Thu ngân), hoặc bấm nút **Thu tiền** ở nhóm Chi phí và thanh toán của trang phiếu khám. Express không có cột Chờ thu ngân: bệnh nhân sang Xong ngay, việc thu làm trên phiếu.
2. Chọn một trong các cách:
   - **Thu đủ:** bỏ trống số tiền, hệ thống tự tính phần còn phải thu.
   - **Thu một phần:** lần đầu phải xác nhận ghi nợ phần còn lại.
   - **Ghi nợ toàn bộ:** 0 đồng, bắt buộc nhập lý do, không chọn hình thức thanh toán.
   - **Phiếu miễn phí** (phải thu 0 đồng): xác nhận 0 đồng một lần để phiếu rời cột Chờ thu ngân.
3. Mỗi khoản thu có tiền được cấp số phiếu thu `PTddMMyy-NNN` và in được tại `/visits/:id/receipt`.
4. Thu nợ nhiều đợt ở màn **Công nợ** (`/debts`).
5. Hủy khoản thu (nút **Hủy khoản thu** trên phiếu, hoặc menu thẻ ở phòng chờ): cần quyền `payment.void` và bắt buộc nhập lý do. Phiếu có nhiều khoản thì phải chỉ rõ khoản cần hủy.

**Quy tắc:**
- Đã thu, còn nợ và phải thu đều **tính ra** từ phiếu và các khoản thu, không lưu riêng.
- Mỗi lần thu không được vượt phần còn phải thu. Ghi nợ toàn bộ chỉ làm được ở lần đầu.
- Khoản thu bị hủy vẫn giữ dòng, chỉ đánh dấu `VOIDED`.
- **Thu trước cận lâm sàng** (khi cấu hình "Thu trước khi thực hiện"):
  - luôn thu đủ phần cận lâm sàng còn thiếu, không thu một phần
  - có số phiếu thu riêng
  - không thay chặng thu ngân: phiếu hoàn thành vẫn chờ thu phần còn lại
- Thu tiền không đụng kho.

**Trạng thái thay đổi:** khoản thu chuyển `PAID` → `VOIDED`. Phiếu khám không đổi trạng thái khi thu tiền.

**Màn hình:**
- Phòng chờ (cột Chờ thu ngân)
- Phiếu khám (tab Chi phí và thanh toán)
- Công nợ (`/debts`)
- Báo cáo: nguồn Thu ngân, Công nợ và Thực thu tổng hợp (D50)

**Đối soát quỹ cuối ngày:** dùng mẫu "Đối soát quỹ hôm nay (thu ngân và quầy dược, theo hình thức)". Mẫu này cộng khoản thu của phiếu khám và tiền thuốc, tách theo hình thức và nguồn thu.

---

## D3. Quầy dược

**Mục đích:** bán thuốc theo toa đã chốt. Bệnh nhân chọn mua thuốc nào và mua bao nhiêu.

**Điều kiện trước:**
- Phiếu khám đã hoàn thành.
- Toa không theo quy trình cũ.
- Gói có `ALLOW_INVENTORY`.

**Các bước:**
1. Dược sĩ mở Quầy dược (`/pharmacy`) và chọn phiếu trong danh sách chờ. Danh sách gồm phiếu đã hoàn thành còn thuốc chưa bán, mới nhất trước.
2. Nhập số lượng mua cho từng dòng: 0 là không mua; mua một phần được; bệnh nhân có thể quay lại mua tiếp.
3. Xem trước phân bổ lô theo FEFO và thành tiền. Dược sĩ có thể sửa lô lấy.
4. Chọn hình thức thanh toán (tiền mặt, chuyển khoản, thẻ), rồi bấm **Xuất kho và thu tiền**.
5. Hủy phiếu bán (bắt buộc nhập lý do, cần quyền `pharmacy.void`, mặc định chỉ Quản lý, D51): hệ thống hoàn kho đúng lô đã xuất. Hoàn tiền cho bệnh nhân làm ngoài hệ thống.

**Quy tắc:**
- Bán thuốc chạy trong một giao dịch: khóa toa, kiểm tra số còn lại và tồn kho, ghi sổ kho `XUAT`, tạo phiếu bán `BTddMMyy-NNN`. Thiếu tồn ở bất kỳ dòng nào thì không ghi gì.
- Số còn lại của một dòng = số kê − tổng số đã bán ở các phiếu bán `ACTIVE`.
- Giá bán = đơn giá đã chụp lúc kê toa.
- Lô chọn tay vẫn chỉ trong lô hợp lệ: còn hạn, thuốc và vị trí đang hoạt động, đủ tồn. Tổng lô lấy của mỗi dòng phải bằng số lượng bán.
- Không bán dòng "Mua ngoài".
- Gửi `Idempotency-Key`. Gửi lại cùng khóa với nội dung khác thì bị từ chối.

**Ngoại lệ:**
- Hai quầy cùng bán một lô: giao dịch tự chạy lại.
- Hủy lại một phiếu đã hủy: nếu cùng khóa và cùng lý do thì nhận lại kết quả cũ, ngược lại bị báo lỗi.

**Trạng thái thay đổi:** phiếu bán chuyển `ACTIVE` → `VOID`. Sổ kho chỉ thêm dòng mới, không sửa dòng cũ.

**Màn hình:** Quầy dược (`/pharmacy`): danh sách chờ, chi tiết toa và lịch sử bán. Báo cáo: nguồn Bán thuốc (D50).

---

## Phát hiện khi rà soát

### Lỗi đã sửa

| # | Lỗi | Sửa |
|---|---|---|
| 1 | Sửa một dòng toa (đổi số lượng, liều, ghi chú) mà request không gửi `unitPrice` thì đơn giá bị đặt lại theo giá danh mục hiện tại. Toa mất giá lúc kê, và quầy dược bán theo giá mới. Lỗi xảy ra với người không có quyền xem chi phí, vì giao diện khi đó không gửi giá. | Giữ ảnh chụp khi vẫn là thuốc cũ. Có thêm test trong `tests/clinical/prescription.integration.test.ts`. |

### Đã quyết định (2026-12-25)

| # | Vấn đề | Quyết định |
|---|---|---|
| Q1 | Tiền thuốc không có trong báo cáo đối soát | [D50](../../../EcosystemClinic/docs/adr/D50-doi-soat-quy-gom-tien-thuoc.md): thêm nguồn Bán thuốc và Thực thu tổng hợp, mẫu "Đối soát quỹ hôm nay" |
| Q2 | Phòng khám Express không ghi nhận tiền khám | [D53](../../../EcosystemClinic/docs/adr/D53-express-thu-tien-tren-phieu.md): Express thu ngay trên phiếu, có màn Công nợ |
| Q3 | Người kê toa ghi đè được đơn giá qua API | [D52](../../../EcosystemClinic/docs/adr/D52-don-gia-toa-lay-tu-danh-muc.md): đơn giá luôn lấy từ danh mục, API bỏ qua `unitPrice` |
| Q4 | Dược sĩ tự bán và tự hủy phiếu bán | [D51](../../../EcosystemClinic/docs/adr/D51-tach-quyen-huy-phieu-ban-thuoc.md): quyền riêng `pharmacy.void`, mặc định chỉ Quản lý |
| Q5 | Kiểm tra thuốc gần hạn và đơn thuốc quốc gia chạy ngoài giao dịch hoàn thành phiếu | Ghi nhận, chưa sửa: rủi ro thấp |

Các ADR nằm ở `EcosystemClinic/docs/adr/`.

### Tài liệu cũ đã sửa trong lần này

- `docs/clinical.md`:
  - "chưa có API chốt lượt khám": thực tế đã có hoàn thành, mở lại và hủy.
  - "Mua ngoài không còn trên giao diện": thực tế vẫn còn và bắt buộc với thuốc gần hạn.
  - "Hoàn thành lại chạy FEFO mới và chặn nếu thiếu tồn": thực tế hoàn thành không trừ kho.
  - "trừ kho vẫn chỉ xảy ra khi hoàn thành phiếu": thực tế kho chỉ trừ ở quầy dược.
  - "Chặng Cấp thuốc và Cận lâm sàng chưa có": thực tế cả hai đã có.
  - "hoàn thành phiếu khám trừ kho": đã bỏ vế trừ kho.
  - "V3 sẽ đưa vào trang": V3 đã làm xong.
  - "chọn lô thủ công chưa làm": thực tế đã có.
- `AGENTS.md`, mục Lâm sàng: "hoàn thành phiếu (kèm trừ kho)… chưa có API hủy" đã sửa theo code.

### Còn cũ, chưa sửa (ngoài phạm vi luồng 1)

- `AGENTS.md`, mục Policy: vẫn ghi AppSheet là production source of truth. Điều này trái với quyết định ngày 2026-12-23 (TH Clinic đã thay AppSheet); cần sửa cùng `docs/README.md`.

---

## Tài liệu nguồn

| Phần | Code |
|---|---|
| Phòng chờ | `src/server/clinical/domain/queue-command.ts`, `adapters/prisma-queue-repository.ts` |
| Phiếu khám, hoàn thành, mở lại, hủy | `src/server/clinical/adapters/prisma-visit-repository.ts`, `src/server/inventory/adapters/prisma-dispense-prescription-repository.ts`, `src/app/api/clinical/visits/[id]/complete/route.ts` |
| Kê toa | `src/server/clinical/domain/prescription-command.ts`, `adapters/prisma-prescription-repository.ts`, `application/prescription-expiry.ts` |
| Thu tiền, công nợ | `src/server/clinical/adapters/prisma-payment-repository.ts`, `prisma-debt-repository.ts`, `src/shared/visit-amount.ts` |
| Quầy dược | `src/server/pharmacy/prisma-pharmacy-repository.ts`, `pharmacy-command.ts` |
| Chặng quy trình | `src/server/settings/application/settings-service.ts` (`isCashierStageActive`) |
| Quyền | `src/server/authz/role-matrix.ts` |

Tài liệu kỹ thuật chi tiết hơn: `docs/clinical.md` (các mục Toa thuốc, Phòng chờ và chặng Thu ngân, V3, Quầy dược).
