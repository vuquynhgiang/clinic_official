# Luồng 2: Cận lâm sàng

**Người đọc:** BA, PO, QA, người mới vào dự án.
**Phạm vi:** quy trình C6 trong bản đồ nghiệp vụ (`EcosystemClinic/docs/nghiep-vu/ban-do-nghiep-vu.md`). Bác sĩ chỉ định xét nghiệm, siêu âm, chụp phim; kỹ thuật viên thực hiện và ghi kết quả; bác sĩ đọc kết quả rồi hoàn thành phiếu. Luồng này nằm giữa bước Khám và bước Thu tiền của [luồng 1](luong-1-tiep-don-kham-thu-tien-quay-duoc.md).
**Nguồn:** code nhánh `main` của `clinic_official` ngày 2026-12-25, đã gồm quyết định D54. Khi tài liệu cũ nói khác, tài liệu này theo code.
**Thuật ngữ:** theo `EcosystemClinic/docs/nghiep-vu/thuat-ngu-va-vai-tro.md`.

---

## Tóm tắt một trang

```text
Bác sĩ                          Thu ngân (nếu thu trước)        Kỹ thuật viên                     Bác sĩ
──────                          ────────────────────────        ─────────────                     ──────
Chỉ định dịch vụ ──────────────► Thu trước tiền CLS ──────────► Bắt đầu ──► Ghi kết quả ────────► Đọc kết quả, hoàn thành phiếu
(giá chụp lại lúc chỉ định)      (chỉ khi cấu hình                (màn Cận lâm sàng            (kết quả + tệp ảnh/PDF,
                                  "Thu trước khi thực hiện")       hoặc trên phiếu)              in phiếu kết quả)
```

Ba điều quan trọng nhất:

1. **Chặng chạy khi có đủ hai điều kiện:** gói có cờ `ALLOW_SUBCLINICAL`, và chặng `PARACLINICAL` được bật trong Cấu hình quy trình. Chặng thôi chạy thì chỉ chặn việc mới; chỉ định và kết quả cũ vẫn xem, in và hủy được (D54).
2. **Còn chỉ định chưa có kết quả thì không hoàn thành được phiếu khám.** Phải ghi kết quả hoặc hủy chỉ định trước.
3. **Tiền cận lâm sàng thuộc tiền phải thu của phiếu khám:** phí khám + giá các chỉ định chưa hủy. Kho không bị ảnh hưởng.

---

## Vai trò trong luồng

Quyền mặc định theo `src/server/authz/role-matrix.ts`. Các quyền cận lâm sàng cần cờ gói `ALLOW_SUBCLINICAL`, trừ quyền xem `paraclinical.view` (D54).

| Vai trò | Làm được gì | Quyền chính |
|---|---|---|
| Bác sĩ | Chỉ định, hủy chỉ định, thực hiện và ghi kết quả | `paraclinical.order`, `paraclinical.perform` |
| Kỹ thuật viên | Thực hiện, ghi kết quả, gắn tệp kết quả. Thấy thông tin chung của phiếu và ghi chú chỉ định, không thấy chẩn đoán và giá. | `paraclinical.perform` |
| Thu ngân | Thu trước tiền cận lâm sàng | `payment.collect` |
| Quản lý | Mọi việc trên, thêm quản lý danh mục dịch vụ | thêm `paraclinical.catalog` |

---

## Danh mục dịch vụ

**Mục đích:** khai báo các dịch vụ cận lâm sàng phòng khám làm được.

**Thông tin của một dịch vụ:**
- **Mã:** viết hoa, không đổi sau khi tạo.
- **Tên** và **giá**.
- **Mô tả mẫu:** dùng để điền sẵn ô "mô tả tổn thương".
- **Kết luận mặc định.**
- **Cấu hình in riêng:** bố cục, tiêu đề, số ảnh tối đa, người ký.

**Quy tắc:**
- Dịch vụ ngừng dùng thì không chỉ định mới được. Chỉ định cũ vẫn giữ nguyên.
- Đổi tên hoặc giá không ảnh hưởng chỉ định đã tạo, vì lúc chỉ định hệ thống đã chụp lại mã, tên và giá.

**Màn hình:** Cấu hình hệ thống → Danh mục chung → Dịch vụ cận lâm sàng (`/settings/paraclinical`).

---

## Các bước

1. **Chỉ định.** Trên phiếu khám nháp, bác sĩ chọn dịch vụ và có thể ghi chú lý do (tối đa 500 ký tự). Đây là phần lâm sàng duy nhất kỹ thuật viên thấy.
   - Hệ thống chụp lại mã, tên và giá dịch vụ.
   - Nếu phòng khám đang cấu hình **Thu trước khi thực hiện**, chỉ định được đánh dấu `prepay_required`.
2. **In phiếu chỉ định** (`/visits/:id/print-orders`), nếu cần. Phiếu này không in giá và kết quả.
3. **Thu trước** (chỉ với chỉ định có `prepay_required`):
   - Thu ở thẻ Cận lâm sàng trên phiếu, hoặc nút "Thu trước" trên phòng chờ.
   - Luôn thu đủ phần còn thiếu của mọi chỉ định thu trước trên phiếu. Không thu một phần, không ghi nợ.
   - Số phiếu thu riêng, ghi rõ "cận lâm sàng thu trước".
4. **Thực hiện.** Kỹ thuật viên mở màn **Cận lâm sàng** (`/paraclinical`), chọn chỉ định và bấm **Bắt đầu**.
5. **Ghi kết quả:**
   - **Mô tả tổn thương:** tùy chọn, điền sẵn từ mô tả mẫu.
   - **Kết luận:** bắt buộc, điền sẵn từ kết luận mặc định.
   - **Tệp ảnh hoặc PDF:** gắn vào chỉ định. Chọn được ảnh nào in lên phiếu.

   Ghi kết quả thẳng từ "chờ thực hiện" cũng được: hệ thống tự ghi mốc bắt đầu.
6. **Sửa kết quả** được khi phiếu khám còn nháp. Người lưu sau cùng được ghi là **Bác sĩ chuyên khoa** và ký trên phiếu in.
7. **In phiếu kết quả** (`/visits/:id/print-result/:orderId`).
8. Bác sĩ đọc kết quả rồi **hoàn thành phiếu khám** (luồng 1).

**Hủy chỉ định:** bắt buộc nhập lý do, và chỉ hủy được khi chưa có kết quả. Muốn đổi ghi chú chỉ định thì hủy rồi chỉ định lại.

**Khi chặng Cận lâm sàng thôi chạy** (tắt trong cấu hình, hoặc gói mất cờ), theo D54:
- Thẻ trên phiếu vẫn hiện các chỉ định đã có, ở chế độ chỉ xem; xem và in được kết quả cũ.
- Không chỉ định, bắt đầu, ghi kết quả hay thu trước mới.
- Chỉ định chưa có kết quả hủy được bởi người có `paraclinical.order` hoặc `visit.write`, để hoàn thành phiếu.
- Trước khi tắt chặng, màn Cấu hình quy trình báo số phiếu còn chỉ định mở và hỏi xác nhận.

---

## Quy tắc

- Mọi thao tác (chỉ định, bắt đầu, ghi kết quả, hủy) chỉ làm được khi phiếu khám còn **nháp**. Phiếu đã hoàn thành khóa mọi thay đổi chỉ định và kết quả. Muốn sửa thì người có `visit.reopen` (mặc định Quản lý) mở lại phiếu.
- Tạo chỉ định bắt buộc gửi `Idempotency-Key`. Gửi lại cùng khóa nhận lại đúng chỉ định cũ.
- **Tiền phải thu** của phiếu = phí khám + giá các chỉ định **chưa hủy**. Chỉ định đã có kết quả hay chưa đều tính.
- **Thu trước theo chỉ định, không theo cấu hình hiện tại:**
  - Chỉ chỉ định tạo **sau khi** bật "Thu trước khi thực hiện" mới phải thu trước.
  - Đổi cấu hình về "Thu một lần ở cuối" thì các chỉ định đã mang cờ vẫn phải thu đủ mới làm được, và vẫn thu trước được.
- Tiền thu trước là một khoản chung cho cả phiếu, không gắn với từng chỉ định:
  - Thêm chỉ định thu trước mới thì phải thu thêm phần mới rồi mới làm được, kể cả chỉ định đã thu trước đó.
  - Hủy một chỉ định mà làm số phải thu trước thấp hơn số đã thu thì bị chặn, cho tới khi hủy khoản thu.
- Thu trước **không** thay chặng Thu ngân. Phiếu hoàn thành vẫn chờ thu phần còn lại (khám + toa cũ). Tiền đã thu trước được trừ vào. Đã thu trước đủ toàn bộ thì phiếu sang thẳng Xong.
- Thu trước chỉ có khi chặng Cận lâm sàng và chặng Thu ngân cùng chạy, không phải Express, và cấu hình chọn "Thu trước khi thực hiện".

---

## Ngoại lệ

- Còn chỉ định chưa có kết quả thì:
  - Không hoàn thành phiếu được (409).
  - Không hủy số thứ tự được.
  - Không hoàn gọi số được (với hoàn gọi số, chỉ cần đã có chỉ định là bị chặn).
- Đã thu trước thì không hủy số, không mở lại, không hủy phiếu được cho tới khi hủy khoản thu.
- Chỉ định và hoàn thành phiếu cùng lúc: hệ thống bảo đảm không bao giờ hoàn thành phiếu còn chỉ định mở. Hai thao tác cùng khóa dòng phiếu khám, và bên hoàn thành chạy lại khi có xung đột.
- Tải tệp vào chỉ định đã hủy, chỉ định của phiếu khác, hoặc phiếu đã hoàn thành đều bị từ chối.

---

## Trạng thái thay đổi

- Chỉ định:
  - `ORDERED` → `IN_PROGRESS` (bắt đầu) → `RESULTED` (ghi kết quả).
  - `ORDERED` hoặc `IN_PROGRESS` → `CANCELLED` (hủy, kèm lý do).
- Phòng chờ, suy ra từ chỉ định, không lưu:
  - Đang khám mà còn chỉ định chưa có kết quả: thẻ ở cột **Đang cận lâm sàng**.
  - Có kết quả hết: thẻ về **Đang khám**, kèm chip "Có kết quả cận lâm sàng".

---

## Màn hình liên quan

| Màn hình | Ai dùng | Nội dung |
|---|---|---|
| Phiếu khám, thẻ Cận lâm sàng | Bác sĩ, kỹ thuật viên | Chỉ định, trạng thái, mô tả, kết luận, tệp, bác sĩ chuyên khoa, giá (chỉ khi có quyền xem chi phí) |
| Cận lâm sàng (`/paraclinical`) | Kỹ thuật viên | Bảng Kanban 4 cột hoặc danh sách. Gồm chỉ định đang mở của phiếu nháp, cộng chỉ định có kết quả hoặc đã hủy trong ngày. Có tìm kiếm và lọc. |
| Phòng chờ | Lễ tân, bác sĩ, thu ngân | Cột Đang cận lâm sàng, nút Thu trước |
| Phiếu in chỉ định, phiếu in kết quả | Bác sĩ, kỹ thuật viên | In theo mẫu của từng dịch vụ |
| Báo cáo | Người có `dataset.clinical` | Nguồn **Chỉ định cận lâm sàng**: theo dịch vụ, thời gian từ chỉ định đến có kết quả |

---

## Phát hiện khi rà soát

### Lỗi đã sửa

| # | Lỗi | Sửa |
|---|---|---|
| 1 | Chỉ định tạo lúc đang "Thu trước khi thực hiện" mang cờ `prepay_required`. Nếu sau đó phòng khám đổi sang "Thu một lần ở cuối", hoặc tắt chặng Thu ngân, hoặc chuyển Express, thì chỉ định vẫn đòi thu trước mới được làm. Nhưng API thu tiền lại từ chối thu trên phiếu nháp vì cấu hình thu trước không còn chạy. Kết quả là chỉ định bị kẹt: chỉ còn cách hủy rồi chỉ định lại. Test cũ còn khẳng định đúng hành vi kẹt này. | Phiếu nháp còn chỉ định thu trước chưa thu đủ thì vẫn thu trước được, không phụ thuộc cấu hình hiện tại (`prisma-payment-repository.ts`). Có thêm test, và test cũ đã sửa theo. |

### Đã quyết định (2026-12-25)

| # | Vấn đề | Quyết định |
|---|---|---|
| Q6 | Tắt chặng hoặc hạ gói khi còn chỉ định mở làm phiếu khám bị kẹt | [D54](../../../EcosystemClinic/docs/adr/D54-tat-chang-cls-chi-chan-viec-moi.md): hủy chỉ định chưa có kết quả luôn làm được (người có `paraclinical.order` hoặc, khi chặng tắt, `visit.write`); màn cấu hình hỏi xác nhận trước khi tắt |
| Q7 | Kết quả cũ bị ẩn khi tắt chặng hoặc hạ gói | D54: luôn trả và hiện chỉ định đã có ở chế độ chỉ xem; `paraclinical.view` không cắt theo gói |

### Ghi nhận, không cần sửa

- Tiền thu trước gộp cho cả phiếu, không gắn từng chỉ định. Đây là thiết kế có chủ đích và đã có test. Ghi lại vì người dùng có thể thắc mắc khi chỉ định đã thu bị chặn lại sau khi thêm chỉ định mới.
- Thẻ phòng chờ chỉ sang cột Đang cận lâm sàng khi số đang ở trạng thái Đang khám. Chỉ định trên phiếu mà số còn Chờ khám (chưa gọi) thì thẻ vẫn ở Chờ khám.

---

## Tài liệu nguồn

| Phần | Code |
|---|---|
| Lệnh, kiểm tra đầu vào | `src/server/clinical/domain/paraclinical-command.ts` |
| Chỉ định, thực hiện, kết quả, hủy | `src/server/clinical/adapters/prisma-paraclinical-repository.ts` |
| Thu trước | `src/server/clinical/adapters/prisma-payment-repository.ts` (`collectPrepay`, `prepaySituation`) |
| Điều kiện chặng chạy, thu trước | `src/server/settings/application/settings-service.ts` (`isParaclinicalStageActive`, `isPrepayActive`) |
| Cổng chặng cho các route ghi | `src/app/api/clinical/paraclinical/gate.ts` |
| Màn kỹ thuật viên | `src/app/api/clinical/paraclinical/queue/route.ts` |
| Tiền phải thu | `src/shared/visit-amount.ts`, `src/server/clinical/application/paraclinical-amount.ts` |

Tài liệu kỹ thuật chi tiết hơn: `docs/clinical.md`, các mục B1–B4, V4, P3 và "Màn Cận lâm sàng".
