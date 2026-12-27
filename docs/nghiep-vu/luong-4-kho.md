# Luồng 4: Kho

Cập nhật: 2026-12-26, đối chiếu với code.

Luồng này gồm các quy trình E1–E8 trong bản đồ nghiệp vụ: cấu trúc kho, nhập kho, kiểm kê, chuyển kho, xuất hủy và trả nhà cung
cấp, xem tồn và cảnh báo, nhập từ file. Bán thuốc theo toa (trừ kho ở quầy dược) nằm ở [luồng 1](luong-1-tiep-don-kham-thu-tien-quay-duoc.md).

Tài liệu kỹ thuật (sổ kho, khóa chống ghi trùng, cấp mã phiếu, API): [../inventory.md](../inventory.md) và
[../inventory-flows.md](../inventory-flows.md).

## Mục đích

Biết chính xác thuốc nào, lô nào, hạn dùng nào đang nằm ở vị trí nào; mọi biến động đều có phiếu và có dấu vết; thuốc không được bán
từ chỗ không được phép bán.

## Vai trò

| Vai trò | Quyền mặc định | Làm gì |
|---|---|---|
| Chủ phòng khám, Quản lý | `stock.view`, `stock.cost.view`, `stock.receive`, `stock.adjust`, `org.manage` (chủ) | Mọi việc trong luồng; dựng cấu trúc kho |
| Thủ kho | `stock.view`, `stock.cost.view`, `stock.receive`, `stock.adjust`, `catalog.manage` | Nhập, kiểm kê, chuyển, xuất; sửa danh mục thuốc |
| Dược sĩ | `stock.view`, `catalog.manage`, `pharmacy.dispense` | Xem tồn, thẻ kho, cảnh báo; bán thuốc. **Không** nhập, kiểm kê, chuyển, xuất |

- `stock.receive`: nhập kho (phiếu nhập, nhà cung cấp, đọc hóa đơn).
- `stock.adjust`: kiểm kê, chuyển kho, xuất kho.
- `stock.cost.view`: thấy giá mua. Người không có quyền này nhận dữ liệu đã bỏ giá mua.
- Việc **mới** cần gói có cờ `ALLOW_INVENTORY`: nhập (`stock.receive`), kiểm kê, chuyển, xuất (`stock.adjust`), bán thuốc
  (`pharmacy.dispense`). Hạ gói mất cờ này thì vẫn **xem** được tồn, giá mua, thẻ kho, phiếu cũ, báo cáo kho, và vẫn **hủy phiếu bán**
  đã có (`pharmacy.void`) ([D58](../../../EcosystemClinic/docs/adr/D58-ha-goi-mat-co-kho-chi-chan-viec-moi.md)). Menu Kho và Quầy dược hiện khi gói có cờ, hoặc khi phòng khám đã có dữ liệu kho.
- Dựng cấu trúc kho (chi nhánh, kho, khu vực, vị trí) cần `org.manage`, xem cần `org.view`.

## Khái niệm

| Khái niệm | Nghĩa |
|---|---|
| Thuốc | Một dòng trong danh mục thuốc của phòng khám. Tồn đếm theo đơn vị nhỏ nhất. |
| Lô | Thuốc + số lô + hạn dùng. Cùng số lô mà khác hạn dùng là hai lô. |
| Vị trí | Chỗ để hàng cụ thể. Cây: chi nhánh → kho → khu vực → dãy → kệ → tầng → vị trí. |
| Dòng tồn | Số lượng của một lô tại một vị trí. |
| Sổ kho | Mỗi biến động là một dòng ghi, không sửa, không xóa. Sửa sai bằng một dòng ghi mới. |
| Thẻ kho | Lịch sử sổ kho của một thuốc, hoặc của một lô tại một vị trí. |

## Quy tắc xuyên suốt

- Tồn không bao giờ âm. Thiếu tồn thì cả phiếu không xác nhận được.
- Mọi phiếu đi theo **Nháp → Xác nhận**. Chỉ lúc xác nhận mới ghi sổ kho. Nháp sửa được, hủy được; đã xác nhận thì khóa.
- Xác nhận là trọn gói: một dòng lỗi thì không dòng nào được ghi.
- Bấm xác nhận hai lần (mạng chậm, bấm lại) không ghi hai lần.
- Thuốc và vị trí đã ngừng sử dụng không dùng được trong phiếu mới, kể cả lúc xác nhận một nháp lập trước đó.
- Mã phiếu do hệ thống cấp: `NK` nhập, `KK` kiểm kê, `CK` chuyển, `XK` xuất, rồi ngày phiếu `ddMMyy` và số thứ tự, ví dụ
  `NK261226-003`. Mã hiện trên form trước khi lưu chỉ là mã dự kiến.
- Ngày, hạn dùng, "hôm nay" tính theo giờ phòng khám (Việt Nam).

## 4.1. Dựng cấu trúc kho (E2)

**Các bước:** Cấu hình hệ thống → **Kho**:

1. Tạo kho trong một chi nhánh.
2. Trong kho, tạo khu vực và chọn loại khu; rồi dãy, kệ, tầng, vị trí.
3. Ghi nhật ký nhiệt độ, độ ẩm theo khu.

**Loại khu và quy tắc GPP** (`src/shared/storage-rules.ts`):

| Loại khu | Nhận thuốc | Được bán, cấp phát từ đây |
|---|---|---|
| Khu thường | Thuốc bảo quản thường (15–30°C) | Có |
| Khu mát | Thuốc bảo quản mát (8–15°C) | Có |
| Khu lạnh | Thuốc bảo quản lạnh (2–8°C) | Có |
| Khu kiểm soát đặc biệt; Khu thuốc độc | Thuốc bảo quản thường | Có |
| Khu biệt trữ; Khu hàng trả về; Khu thu hồi/hủy | Mọi thuốc (giữ tạm) | **Không** |

- Nhập hay chuyển thuốc vào khu nhiệt độ không khớp điều kiện bảo quản của thuốc: bị từ chối, kèm lý do.
- Không bán, không cấp phát từ khu biệt trữ, trả về, thu hồi. Vẫn chuyển đi chỗ khác được, và vẫn xuất hủy hoặc trả nhà cung cấp
  được.
- Nhật ký nhiệt độ, độ ẩm được đối chiếu với ngưỡng của khu (độ ẩm tối đa 75%).

**Vị trí cũ:** phòng khám dùng trước khi có cây kho có 4 vị trí cố định (`KHO-01-KE-A-T01`…`T04`). Các vị trí này không thuộc khu nào nên
không bị quy tắc GPP ràng buộc. Trang Nhập kho tự tạo 4 vị trí này nếu phòng khám chưa có vị trí nào.

**Ngừng dùng vị trí:** chỉ khi vị trí không còn tồn.

## 4.2. Nhập kho (E3)

**Điều kiện trước:** thuốc đang dùng trong danh mục; có vị trí đang dùng.

**Các bước:** Kho → **Nhập kho** → Thêm phiếu.

1. Thông tin phiếu: ngày nhập (mặc định hôm nay), nhà cung cấp (tùy chọn, chọn từ danh mục hoặc tạo nhanh), ghi chú.
2. Thêm thuốc. Mỗi dòng: số lô, hạn dùng, số lượng, giá mua.
3. Chia số lượng mỗi dòng vào một hay nhiều vị trí, theo hai cách nhìn: "Theo thuốc" hoặc "Theo vị trí".
4. Lưu nháp. Nháp được lưu khi chưa chia đủ vị trí.
5. **Xác nhận nhập kho**. Hệ thống:
   - tìm lô theo thuốc + số lô + hạn dùng, chưa có thì tạo lô mới;
   - ghi một dòng nhập vào sổ kho cho mỗi vị trí đã chia;
   - khóa phiếu.
6. Hoặc **Đóng phiếu**: khóa mà không ghi tồn, dùng cho phiếu lập nhầm.

**Quy tắc:**

- Số lô bỏ trống thì lấy ngày nhập dạng `ddMMyyyy`.
- Hạn dùng phải **sau hôm nay** và không trước ngày nhập. Bán thuốc coi lô hạn đến hôm nay là đã hết hạn, nên phiếu nhập cũng không
  nhận lô đó ([D61](../../../EcosystemClinic/docs/adr/D61-han-dung-phieu-nhap-sau-hom-nay.md)). Khi xác nhận, hệ thống kiểm tra lại: lô đã tới hạn trong lúc phiếu còn nháp thì không xác nhận được.
- Một phiếu không lặp cùng thuốc + số lô + hạn dùng.
- Xác nhận đòi mỗi dòng đã chia đủ vào vị trí.
- Một phiếu tối đa một nhà cung cấp.
- Giá mua trên phiếu không cập nhật giá mua trong danh mục thuốc.

**Nguồn phiếu nháp khác:**

- **Đọc hóa đơn (OCR):** chụp hoặc tải hóa đơn, hệ thống đọc ra các dòng, ghép với thuốc trong danh mục, rồi tạo phiếu nháp để người
  dùng kiểm tra. Ảnh hóa đơn được đính kèm phiếu.
- **Tạo từ Excel** (E8): file `.xlsx` hoặc `.csv` tạo phiếu nháp. Dùng được cho tồn đầu kỳ.
- **Trợ lý AI:** tạo nháp phiếu nhập để người dùng xác nhận.

Cả ba chỉ tạo **nháp**; luôn phải có người xác nhận.

**Ngoại lệ:**

- Thuốc hoặc vị trí bị ngừng dùng sau khi lập nháp: xác nhận bị từ chối.
- Phiếu đã xác nhận không sửa được. Nhập sai thì **Hủy phiếu đã xác nhận** ([D59](../../../EcosystemClinic/docs/adr/D59-huy-phieu-kho-da-xac-nhan.md)): nhập lý do (ít nhất 3 ký tự), hệ thống
  trừ lại toàn bộ số đã nhập, đúng vị trí và lô, bằng các dòng điều chỉnh, rồi chuyển phiếu sang **Đã hủy**. Dòng nhập gốc vẫn ở
  trong sổ kho. Quyền như lúc nhập (`stock.receive`).
- Không hủy được nếu một phần hàng đã bán, chuyển hoặc xuất tiếp (không đủ tồn để trừ lại). Khi đó điều chỉnh bằng kiểm kê.

## 4.3. Kiểm kê (E4)

**Các bước:** Kho → **Kiểm kê** → Thêm phiếu.

1. Chọn các dòng tồn cần đếm (theo vị trí, lô). Hệ thống chốt **số trên sổ** lúc lập hoặc sửa phiếu.
2. Nhập **số thực tế** từng dòng, ghi lý do.
3. **Xác nhận**: dòng nào chênh lệch thì ghi một dòng điều chỉnh vào sổ kho (tăng hoặc giảm). Dòng khớp thì bỏ qua.

**Quy tắc:**

- Nếu số trên sổ đã đổi từ lúc lập phiếu (có người nhập, bán, chuyển ở giữa), xác nhận bị từ chối: phải mở phiếu sửa lại để lấy số mới.
- Chỉ đếm được dòng tồn đã có trong hệ thống. Tìm thấy lô chưa từng nhập thì làm phiếu nhập, không làm kiểm kê.
- Đây là cách điều chỉnh tồn tự do trên giao diện. Phiếu kiểm kê đã xác nhận không hủy được: sai thì làm phiếu kiểm kê mới.

## 4.4. Chuyển kho (E5)

**Các bước:** Kho → **Chuyển kho** → Thêm phiếu: chọn dòng tồn nguồn, chọn vị trí đích, nhập số lượng, ghi lý do, rồi **Xác nhận**.

**Quy tắc:**

- Nguồn và đích phải khác nhau.
- Mỗi dòng ghi hai dòng sổ kho: giảm ở nguồn, tăng ở đích, cùng lô.
- Thiếu tồn ở nguồn thì cả phiếu không xác nhận được.
- Đích là khu nhiệt độ thì phải khớp điều kiện bảo quản của thuốc.
- Phiếu đã xác nhận hủy được bằng **Hủy phiếu đã xác nhận** ([D59](../../../EcosystemClinic/docs/adr/D59-huy-phieu-kho-da-xac-nhan.md)): hàng chuyển ngược từ đích về nguồn, bắt buộc lý do, quyền
  `stock.adjust`. Hàng ở đích đã bán, chuyển hoặc xuất tiếp thì không hủy được. Một phiếu chỉ đảo được một lần.

## 4.5. Xuất hủy, trả nhà cung cấp (E6)

**Các bước:** Kho → **Xuất kho** → Thêm phiếu: chọn loại **Hủy** hoặc **Trả nhà cung cấp**, chọn dòng tồn, số lượng, lý do, rồi
**Xác nhận**.

**Quy tắc:**

- Trả nhà cung cấp bắt buộc chọn nhà cung cấp từ danh mục; gõ tên mới thì hệ thống thêm vào danh mục khi lưu (trùng tên, không
  phân biệt hoa thường, thì dùng lại nhà cung cấp đã có) ([D60](../../../EcosystemClinic/docs/adr/D60-tra-nha-cung-cap-chon-tu-danh-muc.md)). Phiếu cũ chỉ có tên gõ tay vẫn hiện tên đó. File Excel và trợ lý AI
  gửi tên nhà cung cấp, cũng được ghép vào danh mục như vậy.
- Xuất từ khu biệt trữ, trả về, thu hồi được phép (đó là việc của các khu này).
- Mỗi dòng ghi một dòng giảm trong sổ kho.
- Phiếu đã xác nhận hủy được ([D59](../../../EcosystemClinic/docs/adr/D59-huy-phieu-kho-da-xac-nhan.md)): hàng nhập lại đúng vị trí và lô cũ, bắt buộc lý do, quyền `stock.adjust`.

## 4.6. Xem tồn, thẻ kho, cảnh báo, báo cáo (E7)

- **Tồn kho:** hai cách xem, theo sản phẩm (cộng mọi lô, mọi vị trí) và theo vị trí (từng lô tại từng vị trí). Mỗi dòng mở được
  **thẻ kho**.
- **Cảnh báo** (chuông trên đầu trang):
  - hạn dùng: lô còn tồn đã quá hạn, hết hạn hôm nay, hoặc còn ≤ 30, ≤ 60, ≤ 90 ngày;
  - tồn thấp: tổng tồn của thuốc dưới ngưỡng đặt trong danh mục (chỉ thuốc có ngưỡng > 0).
- Đánh dấu "đã xem" là của riêng từng người, chỉ áp cho cảnh báo hạn dùng. Lô chuyển sang mức nặng hơn thì cảnh báo hiện lại.
- **Báo cáo:** mẫu "Hạn dùng" và "Tồn thấp" trong Báo cáo; báo cáo tồn lọc theo thuốc, lô, vị trí, trạng thái và xuất CSV.

## 4.7. Bán thuốc và kho

Xuất kho theo toa do **phiếu bán thuốc** ở quầy dược làm (luồng 1, mục quầy dược):

- chọn lô theo **hạn dùng sớm nhất trước** (FEFO), rồi ngày nhập sớm hơn;
- bỏ qua lô hết hạn (hạn ≤ hôm nay), lô không có hạn dùng, vị trí ngừng dùng, và khu không được bán;
- hủy phiếu bán thì hoàn kho đúng lô, đúng vị trí.

Hoàn thành phiếu khám **không** trừ kho.

## Trạng thái phiếu

| Phiếu | Trạng thái | Chuyển |
|---|---|---|
| Nhập kho | Nháp → Đã xác nhận → (Đã hủy), hoặc Nháp → Đã đóng | Đã xác nhận ghi tồn; Đã đóng thì không; Đã hủy sau xác nhận thì trừ lại tồn |
| Chuyển kho, Xuất kho | Nháp → Đã xác nhận → (Đã hủy), hoặc Nháp → Đã hủy | Chỉ Đã xác nhận ghi tồn; hủy sau xác nhận thì ghi bút toán đảo |
| Kiểm kê | Nháp → Đã xác nhận, hoặc Nháp → Đã hủy | Chỉ Đã xác nhận ghi tồn |

Phiếu hủy sau xác nhận hiện "Đã hủy" kèm lý do; phiếu nháp bị hủy thì không có lý do.

## Màn hình liên quan

| Màn hình | Đường dẫn |
|---|---|
| Danh mục thuốc và dụng cụ y tế | `/settings/medicines` |
| Cấu trúc kho, nhật ký nhiệt độ | `/settings/warehouses` |
| Tồn kho, thẻ kho | `/inventory/stock` |
| Nhập kho; đọc hóa đơn | `/inventory/receipts`, `/inventory/receipts/ocr` |
| Kiểm kê | `/inventory/count` |
| Chuyển kho | `/inventory/operations` (tên đường dẫn cũ, đây là màn phiếu chuyển kho) |
| Xuất kho | `/inventory/dispatch` |
| Báo cáo | `/reports` |

## Phát hiện khi đối chiếu (2026-12-26)

### Đã quyết định

| Mã | Câu hỏi | Quyết định |
|---|---|---|
| Q11 | Gói mất cờ `ALLOW_INVENTORY` (hạ gói) thì mọi quyền kho và quầy dược bị cắt: tồn, thẻ kho, phiếu cũ không xem được; phiếu bán đã thu tiền không hủy được để hoàn tiền. Cận lâm sàng đã chọn nguyên tắc "chỉ chặn việc mới" (ADR D54 trong repo EcosystemClinic). | Áp cùng nguyên tắc: khi mất cờ vẫn **xem** được tồn, thẻ kho, phiếu cũ, báo cáo kho, và vẫn **hủy phiếu bán** đã có; chặn nhập, kiểm kê, chuyển, xuất, bán mới. Menu Kho chỉ hiện khi phòng khám đã có dữ liệu kho. Làm theo đề xuất ([D58](../../../EcosystemClinic/docs/adr/D58-ha-goi-mat-co-kho-chi-chan-viec-moi.md)). |
| Q12 | Phiếu đã xác nhận không có cách sửa sai trên giao diện. Phiếu nhập không hủy được; phiếu chuyển, xuất chỉ sửa được qua API (`CORRECTION`), màn hình cho việc này đã viết nhưng không gắn vào đâu. Hiện chỉ còn cách kiểm kê, làm mất dấu vết phiếu gốc. | Thêm **Hủy phiếu đã xác nhận** cho phiếu nhập, chuyển, xuất: ghi bút toán đảo toàn phiếu, bắt buộc lý do, chỉ khi còn đủ tồn để đảo, quyền như lúc lập phiếu. Bỏ màn hình `OperationManagement` không dùng. Làm theo đề xuất ([D59](../../../EcosystemClinic/docs/adr/D59-huy-phieu-kho-da-xac-nhan.md)); phiếu kiểm kê không hủy sau xác nhận. |
| Q13 | Trả nhà cung cấp gõ tay tên nhà cung cấp, không chọn từ danh mục như phiếu nhập; không lọc được hàng trả theo nhà cung cấp. | Chọn từ danh mục nhà cung cấp (có tạo nhanh), giữ tên gõ tay cho phiếu cũ. Làm theo đề xuất ([D60](../../../EcosystemClinic/docs/adr/D60-tra-nha-cung-cap-chon-tu-danh-muc.md)). |
| Q14 | Phiếu nhập nhận lô có hạn dùng **đúng hôm nay** (có test khẳng định, `tests/shared/clinic-date.test.ts`), nhưng bán thuốc (FEFO) coi lô hạn ≤ hôm nay là hết hạn và cảnh báo xếp nó vào mức "hết hạn hôm nay". Nhập xong là lô không bán được. | Phiếu nhập đòi hạn dùng **sau** hôm nay, cho khớp với FEFO. Nếu phòng khám cần ghi nhận lô hết hạn hôm nay (ví dụ để làm phiếu hủy) thì nên đi đường kiểm kê, không phải nhập. Làm theo đề xuất ([D61](../../../EcosystemClinic/docs/adr/D61-han-dung-phieu-nhap-sau-hom-nay.md)). |

### Ghi nhận, chưa cần sửa

- Trang Nhập kho tự tạo 4 vị trí cũ khi phòng khám chưa có vị trí nào. Việc này chạy lúc mở trang, kể cả với người chỉ có quyền xem
  hoặc khi phòng khám đang tạm ngưng (chỉ xem).
- Ngày nhập không bị chặn ở tương lai.
- Thủ kho có `catalog.manage` (sửa danh mục thuốc, kể cả giá bán); dược sĩ chỉ xem kho.
- Lô tạo thẳng qua API `POST /api/inventory/lots` (không có màn hình) chỉ đòi hạn dùng không trước ngày nhập đầu.

## Tài liệu nguồn

- Code:
  - `src/server/inventory/` (sổ kho, phiếu, FEFO, cảnh báo, báo cáo, OCR);
  - `src/server/warehouse/`, `src/shared/storage-rules.ts` (cây kho, quy tắc GPP);
  - `src/app/api/inventory/`, `src/app/(clinic)/inventory/`, `src/app/(clinic)/settings/warehouses/`;
  - `src/server/authz/role-matrix.ts` (quyền, cờ gói).
- Tài liệu: [../inventory.md](../inventory.md), [../inventory-flows.md](../inventory-flows.md),
  `_bmad-output/implementation-artifacts/spec-2-*`, `spec-2-9-ocr-smart-receipt.md`.
