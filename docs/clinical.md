# Lâm sàng

Code nằm ở `src/server/clinical/`. Mô hình dữ liệu xem [data-model.md](data-model.md#lâm-sàng).

## Hồ sơ bệnh nhân

**API:** `GET/POST /api/clinical/patients`, `GET/PATCH /api/clinical/patients/:id`.

- **Mã hồ sơ:** `BNyyMMdd-NNN`, cấp trong transaction bằng `patient_code_sequences` (upsert theo ngày phòng khám).
- **Dữ liệu:**
  - Họ tên (bắt buộc), giới tính (`Nam`, `Nữ`, `Khác`, `Chưa xác định`), ngày sinh (không ở tương lai), số điện thoại, địa chỉ, ghi chú.
  - `birthYear` là dữ liệu legacy từ AppSheet. UI không hiển thị trường này, nhưng khi lưu phải giữ nguyên giá trị để không xóa mất dữ liệu cũ. Không được nhập cùng lúc cả ngày sinh và năm sinh.
- **Số điện thoại:** lưu `phone_raw` như người dùng nhập, và `phone_normalized` để tìm kiếm. Tìm kiếm khớp cả các biến thể `0…`, `84…`, `+84…`.
- **Phát hiện trùng:** tìm bệnh nhân đang hoạt động có cùng số điện thoại chuẩn hóa và họ tên trùng hoặc chứa nhau.
  - Khi **tạo mới**: server trả lỗi `DUPLICATE_CANDIDATES` kèm danh sách ứng viên. Client gửi lại với `confirmDuplicate: true` trong body để vẫn tạo.
  - Khi **cập nhật**: nếu trùng với hồ sơ khác, trả `CONFLICT`.
- **Idempotency:** tạo hồ sơ bắt buộc header `Idempotency-Key`. Key trùng nhưng payload khác trả `CONFLICT`.

## Lượt khám

**API:** `GET/POST /api/clinical/visits`, `GET/PUT /api/clinical/visits/:id`.

- **Tạo:**
  - Bắt buộc header `Idempotency-Key`.
  - Lượt khám tạo ra ở trạng thái `DRAFT`, **kèm một toa thuốc `DRAFT` rỗng** trong cùng transaction.
  - Thiếu `visitDate` thì server lấy ngày phòng khám hôm nay.
- **Nội dung khám** (text, mặc định rỗng): lý do khám, triệu chứng, dấu hiệu khám, chẩn đoán, kết luận, khuyến nghị.
- **Phí dịch vụ:** `serviceFeeVnd` nguyên, không âm, bội số của 1.000.
- **Tổng tiền** trả về = phí dịch vụ + tổng tiền toa.
- **Sửa:** chỉ khi lượt khám còn `DRAFT` (`updateMany ... where status = DRAFT` để chống race). Được đổi bệnh nhân, ngày khám và các trường nội dung.
- **Danh sách:** tìm theo mã hồ sơ, họ tên hoặc số điện thoại; sắp theo ngày khám mới nhất; phân trang.

### Visit và Version

Theo quy ước nghiệp vụ trong `AGENTS.md`:

- Mỗi lần bệnh nhân quay lại tạo một **Visit** mới; tái khám được tính theo số Visit.
- **Version** là bản kế nhiệm của cùng một Visit sau khi đã chốt. Bản đã chốt không sửa đè mà phải tạo version mới có liên kết kế nhiệm. Draft và version không được đếm là một lần tái khám.

Trạng thái `CONFIRMED`/`CANCELLED` đã có trong schema, nhưng **chưa có API chốt lượt khám hoặc tạo version**. Tính năng này thuộc story 3.5 (`_bmad-output/implementation-artifacts/spec-3-5-gan-anh-va-chot-phien-ban-luot-kham.md`).

## Toa thuốc

**API:**

```text
GET    /api/clinical/visits/:id/prescription                   xem toa
POST   /api/clinical/visits/:id/prescription                   thêm dòng { medicineId, quantityBase }
PUT    /api/clinical/visits/:id/prescription/lines/:lineId     sửa dòng
DELETE /api/clinical/visits/:id/prescription/lines/:lineId     xóa dòng
POST   /api/clinical/visits/:id/prescription/preview           kiểm tra tồn và đề xuất FEFO
```

- Chỉ sửa được khi **cả** lượt khám và toa đều `DRAFT`. Repository khóa hai dòng bằng `SELECT ... FOR UPDATE OF p, v` trước khi ghi.
- Mỗi dòng lưu **snapshot** đơn vị cơ sở, hệ số quy đổi và đơn giá (`price_vnd` của thuốc) tại thời điểm kê. Đổi giá thuốc sau đó không ảnh hưởng toa đã kê.
- `quantityBase` là số lượng theo đơn vị cơ sở. Thành tiền dòng = `quantityBase × unitPriceVndSnapshot`.
- `notes` là ghi chú tự do theo từng dòng (vd cách dùng, liều lượng chi tiết), tối đa 500 ký tự, không bắt buộc.
- `prescriptions.total_amount_vnd` được tính lại và lưu sau mỗi thay đổi dòng — đây là **nguồn duy nhất** khi đọc (không tính lại từ các dòng ở tầng đọc), kèm validate chặn vượt giới hạn `Int32`.
- Không kê được thuốc đã ngừng sử dụng.
- Preview FEFO chỉ đề xuất lô và vị trí, **chưa trừ tồn** (xem [inventory.md](inventory.md#fefo)). Trạng thái `PENDING_DISPENSE` dành cho luồng xuất kho theo toa, hiện chưa triển khai.
