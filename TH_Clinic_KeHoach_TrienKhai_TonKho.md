# TH Clinic — Kế hoạch & Task triển khai module Quản lý tồn kho thuốc

Phạm vi: tích hợp quản lý vị trí/lô/tồn kho thuốc vào hệ thống TH Clinic hiện có (AppSheet + Google Sheets), nối trực tiếp với luồng kê toa (`MEDICINE_TRANS`) đang chạy production.

Nguyên tắc xuyên suốt:
- Không sửa cấu trúc 5 bảng gốc (`PATIENTS`, `TRANSACTIONS`, `MEDICINE_TRANS`, `MEDICINES`, `CONFIG`) trước khi giai đoạn 0 hoàn tất.
- `INVENTORY_LEDGER` là sổ append-only — mọi thay đổi tồn kho, dù từ nhập kho hay từ kê toa, đều phải đi qua bảng này trước khi cộng vào `STOCK_BY_LOCATION`.
- Giai đoạn 4 (xuất kho tự động khi kê toa) là điểm chạm production rủi ro nhất — triển khai ở chế độ xác nhận thủ công trước, tự động sau.

---

## Bảng tổng hợp giai đoạn

| GĐ | Nội dung | Bảng liên quan | Phụ thuộc |
|---|---|---|---|
| 0 | Chuẩn hoá danh mục thuốc | `MEDICINES`, `BARCODES` | Không |
| 1 | Vị trí kho + QR | `LOCATIONS` | Không (song song GĐ 0) |
| 2 | Lô & sổ tồn kho (lõi kế toán) | `LOTS`, `INVENTORY_LEDGER`, `STOCK_BY_LOCATION` | GĐ 0, 1 |
| 3 | Phiên nhập kho | `RECEIVING_SESSIONS`, `RECEIVING_SESSION_DETAILS` | GĐ 2 |
| 4 | Xuất kho tự động khi kê toa | `MEDICINE_TRANS` (mở rộng) | GĐ 2, 3 đã test ổn |
| 5 | Cảnh báo & báo cáo | tất cả | GĐ 4 |
| 6 | Chuẩn bị migrate Web/SQL | tất cả | Sau khi GĐ 0-5 chạy ổn định |

---

## GIAI ĐOẠN 0 — Chuẩn hoá danh mục thuốc

- [ ] **P0-1.** Thêm cột mới vào `MEDICINES`: `unit_base` (Text), `packing_spec` (Text), `storage_condition` (Text), `controlled` (Yes/No), `min_stock` (Number).
- [ ] **P0-2.** Tạo bảng mới `BARCODES`: `barcode` (Text, Key), `medicine_id` (Ref → MEDICINES), `packing_level` (Enum: Vỉ/Hộp/Thùng), `qty_base` (Number).
- [ ] **P0-3.** Nhập barcode thực tế cho toàn bộ thuốc đang có trong `MEDICINES` (ít nhất 1 barcode/thuốc — mức Hộp).
- [ ] **P0-4.** Add bảng `BARCODES` vào AppSheet app, kiểm tra Ref hoạt động đúng (chọn `medicine_id` trong `BARCODES` phải kéo được tên thuốc từ `MEDICINES`).

**DoD:** Từ 1 barcode bất kỳ trong `BARCODES`, tra ngược ra đúng `MEDICINES.name` và `qty_base`.

---

## GIAI ĐOẠN 1 — Vị trí kho & mã QR

- [ ] **P1-1.** Tạo bảng `LOCATIONS`: `id` (Text, Key, format `K{n}{row}{shelf}{floor}{cell}`), `warehouse`, `row`, `shelf`, `floor`, `cell`, `storage_type` (Enum: Thường/Lạnh 2-8°C/Kiểm soát đặc biệt), `active` (Yes/No).
- [ ] **P1-2.** Nhập toàn bộ vị trí thực tế của kệ 4 tầng hiện có (chia mỗi tầng thành các ô nếu tầng dài).
- [ ] **P1-3.** Thêm cột `qr_content` = App formula `CONCATENATE("LOC:", [id])`.
- [ ] **P1-4.** Trong Google Sheets (không phải AppSheet), thêm cột `qr_image` = `=IMAGE("https://quickchart.io/qr?text="&ENCODEURL(qr_content_cell)&"&size=150")`.
- [ ] **P1-5.** In tem QR, dán lên từng ô kệ thực tế.

**DoD:** Quét thử 1 tem QR bằng app scan bất kỳ, ra đúng chuỗi `LOC:<id>` khớp với bảng `LOCATIONS`.

---

## GIAI ĐOẠN 2 — Lô & sổ tồn kho (lõi kế toán kho)

- [ ] **P2-1.** Tạo bảng `LOTS`: `id` (Text, Key Expression = `CONCATENATE([medicine_id],"-",[lot_number])`), `medicine_id` (Ref), `lot_number` (Text), `expired_date` (Date), `first_received_date` (Date).
- [ ] **P2-2.** Tạo bảng `INVENTORY_LEDGER` (append-only): `id` (auto), `type` (Enum: NHẬP/XUẤT/CHUYỂN/KIỂM KÊ), `location_id` (Ref), `medicine_id` (Ref), `lot_id` (Ref), `transaction_id` (Ref → TRANSACTIONS, cho phép rỗng), `qty_delta` (Number, dương khi nhập/âm khi xuất), `performed_by` (App formula `USEREMAIL()`), `performed_at` (App formula `NOW()`).
- [ ] **P2-3.** Khoá quyền: trong AppSheet, tắt Update/Delete trên `INVENTORY_LEDGER` ở mức UX (chỉ cho Add) để giữ đúng tính chất append-only.
- [ ] **P2-4.** Tạo bảng `STOCK_BY_LOCATION`: `id` (Key Expression = `CONCATENATE([location_id],"|",[medicine_id],"|",[lot_id])`), `location_id` (Ref), `medicine_id` (Ref), `lot_id` (Ref), `qty_on_hand` (Number), `updated_at` (Number).
- [ ] **P2-5.** Viết Bot `Bot_CapNhatTon`:
  - Event: Data change → Adds trên `INVENTORY_LEDGER`.
  - Process step 1 (Condition): luôn chạy.
  - Process step 2: Run a task on a set of rows → Referenced rows: tìm trong `STOCK_BY_LOCATION` theo `id = CONCATENATE([_THISROW].[location_id],"|",[_THISROW].[medicine_id],"|",[_THISROW].[lot_id])`.
    - Nếu **không tìm thấy** → `Add a row` vào `STOCK_BY_LOCATION` với `qty_on_hand = [_THISROW].[qty_delta]`.
    - Nếu **tìm thấy** → `Set the values of some columns in this row` → `qty_on_hand = [qty_on_hand] + [_THISROW].[qty_delta]`, `updated_at = NOW()`.
- [ ] **P2-6.** Test thủ công: thêm tay 1 dòng vào `INVENTORY_LEDGER` (type NHẬP, qty_delta = 100), kiểm tra `STOCK_BY_LOCATION` tự sinh đúng dòng và đúng số. Thêm tiếp 1 dòng XUẤT (qty_delta = -30), kiểm tra cộng dồn còn 70.

**DoD:** 2 test case ở P2-6 chạy đúng, không cần chạm tay vào `STOCK_BY_LOCATION`.

> Đây là chỗ để bắt đầu viết những dòng công thức/Bot đầu tiên — xem mục "Bắt đầu từ đâu" cuối tài liệu.

---

## GIAI ĐOẠN 3 — Phiên nhập kho

- [ ] **P3-1.** Tạo bảng `RECEIVING_SESSIONS`: `id` (auto), `location_id` (Ref), `scan_date` (App formula `TODAY()`), `default_lot` (Initial value `TEXT(TODAY(),"ddmmyy")`, cho sửa), `default_expired` (Date, cho sửa), `performed_by`, `status` (Enum: Đang mở/Đã đóng), `started_at`, `closed_at`.
- [ ] **P3-2.** Tạo bảng `RECEIVING_SESSION_DETAILS`: `id` (auto), `session_id` (Ref), `barcode` (Text, Scan type), `medicine_id` (App formula `LOOKUP([barcode],"BARCODES","barcode","medicine_id")`), `quantity` (Initial value `LOOKUP([barcode],"BARCODES","barcode","qty_base")`, cho sửa), `lot_number` (Initial value `[session_id].[default_lot]`, cho sửa), `expired_date` (Initial value `[session_id].[default_expired]`, cho sửa).
- [ ] **P3-3.** Dựng View: Form mở phiên (quét QR vị trí → tạo `RECEIVING_SESSIONS`) + Detail view có nút "+ Quét thuốc" mở thẳng Form của `RECEIVING_SESSION_DETAILS` với `session_id` gán sẵn, bật "Save & add another" để camera mở lại ngay.
- [ ] **P3-4.** Tạo Action `KetThucPhien` trên `RECEIVING_SESSIONS`: `Set the values of some columns` → `status = "Đã đóng"`, `closed_at = NOW()`.
- [ ] **P3-5.** Viết Bot `Bot_DongPhien`:
  - Event: Data change → Updates trên `RECEIVING_SESSIONS`, Condition: `[status] = "Đã đóng"`.
  - Process: Run a task on a set of rows → Referenced rows = `RECEIVING_SESSION_DETAILS` có `session_id = [_THISROW].[id]`. Với mỗi dòng:
    1. Nếu `LOTS` chưa có `id = CONCATENATE([medicine_id],"-",[lot_number])` → Add row vào `LOTS`.
    2. Add row vào `INVENTORY_LEDGER`: `type="NHẬP"`, `location_id=[_THISROW].[session_id].[location_id]`, `medicine_id`, `lot_id`, `qty_delta=[quantity]`.
- [ ] **P3-6.** Test: mở 1 phiên, quét (nhập tay giả lập) 3 barcode khác nhau, đóng phiên, kiểm tra `STOCK_BY_LOCATION` cộng đúng cả 3.

**DoD:** Test P3-6 ra đúng số, `RECEIVING_SESSION_DETAILS` không còn là nguồn số liệu chính thức (chỉ nháp).

---

## GIAI ĐOẠN 4 — Xuất kho tự động khi kê toa

- [ ] **P4-1.** Thêm cột `lot_id` (Ref → LOTS) và `location_id` (Ref → LOCATIONS) vào `MEDICINE_TRANS`.
- [ ] **P4-2.** Viết Suggested values cho `lot_id` theo FEFO:
  `ORDERBY(SELECT(STOCK_BY_LOCATION[lot_id], AND([medicine_id]=[_THISROW].[medicine_id],[qty_on_hand]>0)), LOOKUP([lot_id],"LOTS","id","expired_date"), TRUE)`
  → chọn hiển thị mặc định dòng đầu, nhân viên có thể đổi tay.
- [ ] **P4-3.** Chạy ở **chế độ xác nhận thủ công** 2-4 tuần: chưa viết Bot, chỉ để nhân viên tự thấy đề xuất và **tự tạo tay** 1 dòng `INVENTORY_LEDGER` XUẤT tương ứng (qua Action riêng), theo dõi log sai lệch.
- [ ] **P4-4.** Sau khi ổn định, viết Bot `Bot_XuatKho`:
  - Event: Adds trên `MEDICINE_TRANS`.
  - Process: Add row vào `INVENTORY_LEDGER`: `type="XUẤT"`, `qty_delta = -[quantity]`, `transaction_id=[transaction_id]`, `medicine_id`, `lot_id`, `location_id`.
- [ ] **P4-5.** Tắt bước xác nhận thủ công ở P4-3, chuyển hẳn sang tự động.

**DoD:** Tạo 1 toa thuốc test, `STOCK_BY_LOCATION` tự trừ đúng số mà không cần thao tác thêm nào ngoài luồng kê toa hiện tại.

---

## GIAI ĐOẠN 5 — Cảnh báo & báo cáo

- [ ] **P5-1.** Bot cảnh báo `LOTS.expired_date` còn ≤ 90/60/30 ngày (Email hoặc Push).
- [ ] **P5-2.** Bot/Dashboard cảnh báo khi tổng `qty_on_hand` theo `medicine_id` < `MEDICINES.min_stock`.
- [ ] **P5-3.** View báo cáo tồn kho theo vị trí và theo thuốc (Group by `location_id` / `medicine_id`, sort FEFO).

---

## GIAI ĐOẠN 6 — Chuẩn bị migrate Web/SQL

- [ ] **P6-1.** Áp nguyên tắc loại bỏ dereference/virtual column (đã nêu trong tài liệu kiến trúc gốc) cho toàn bộ 7 bảng mới, không riêng 5 bảng cũ.
- [ ] **P6-2.** Viết DDL SQL tương ứng cho 12 bảng (dựa trên ERD đã thống nhất).
- [ ] **P6-3.** Map từng Bot AppSheet (`Bot_CapNhatTon`, `Bot_DongPhien`, `Bot_XuatKho`) thành transaction Backend tương ứng.

---

## Bắt đầu từ đâu — 3 việc làm ngay hôm nay

Không cần chờ hoàn thành cả GĐ 0-1 mới bắt đầu — 3 việc dưới đây độc lập, làm song song được ngay:

1. **P0-1 + P0-2**: thêm cột vào `MEDICINES`, tạo bảng `BARCODES` — thuần thao tác trên Google Sheets, 15-20 phút.
2. **P1-1 + P1-3**: tạo bảng `LOCATIONS`, viết công thức `qr_content` — cũng thuần Google Sheets.
3. **P2-1 → P2-5**: đây là phần có "dòng code" đầu tiên thật sự — Key Expression của `LOTS`/`STOCK_BY_LOCATION` và Bot `Bot_CapNhatTon` ở trên. Khuyến nghị bắt đầu viết Bot này trước tiên vì mọi giai đoạn sau (3, 4) đều phụ thuộc nó, và P2-6 cho bạn 1 test case rõ ràng để biết Bot đã đúng hay chưa trước khi nối vào bất kỳ luồng nghiệp vụ thật nào.
