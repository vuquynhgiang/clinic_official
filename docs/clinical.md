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
- **Phí dịch vụ:** `serviceFee` nguyên, không âm, bội số của 1.000.
- **Tổng tiền** trả về = phí dịch vụ + tổng tiền toa.
- **Ngày hẹn tái khám** (`revisitDate`, ngày lịch, tùy chọn): khi tạo, bỏ trống nghĩa là không hẹn (lưu `null`). Khi sửa, **phải phân biệt rõ 3 trạng thái**: thiếu field trong body = giữ nguyên giá trị cũ (theo đúng cơ chế partial-update chung của update endpoint); gửi `null` tường minh = xóa ngày hẹn; gửi chuỗi `YYYY-MM-DD` = đặt/đổi ngày hẹn. Trang `/reminders` (Story 5.3) đọc field này để nhắc lịch tái khám — xem chi tiết luồng ở phần "Nhắc lịch tái khám" cuối file.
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
POST   /api/clinical/visits/:id/prescription/dispense          trừ tồn kho theo FEFO, chốt toa (header Idempotency-Key)
```

- Chỉ sửa được khi **cả** lượt khám và toa đều `DRAFT`. Repository khóa hai dòng bằng `SELECT ... FOR UPDATE OF p, v` trước khi ghi.
- Mỗi dòng lưu **snapshot** đơn vị cơ sở, hệ số quy đổi và đơn giá (`price` của thuốc) tại thời điểm kê. Đổi giá thuốc sau đó không ảnh hưởng toa đã kê.
- `quantityBase` là số lượng theo đơn vị cơ sở. Thành tiền dòng = `quantityBase × unitPriceSnapshot`.
- `notes` là ghi chú tự do theo từng dòng (vd cách dùng, liều lượng chi tiết), tối đa 500 ký tự, không bắt buộc.
- `prescriptions.total_amount` được tính lại và lưu sau mỗi thay đổi dòng — đây là **nguồn duy nhất** khi đọc (không tính lại từ các dòng ở tầng đọc), kèm validate chặn vượt giới hạn `Int32`.
- Không kê được thuốc đã ngừng sử dụng.
- Preview FEFO (`/prescription/preview`) chỉ đề xuất lô và vị trí, **không trừ tồn**, chỉ dùng để xem trước.
- **Trừ tồn kho** (`/prescription/dispense`, UI nút "Trừ tồn kho") thực sự ghi ledger: chạy lại phân bổ FEFO trong cùng transaction Serializable (không dùng kết quả preview cũ, tránh race condition giữa lúc xem trước và lúc xác nhận), từ chối nếu không đủ tồn (`INSUFFICIENT_STOCK`), rồi ghi một dòng `XUAT` cho mỗi lô được phân bổ qua `postLedgerEntryInTransaction` và chuyển `Prescription.status` sang `CONFIRMED`. Sau khi `CONFIRMED`, toa bị khóa cứng — không thêm/sửa/xóa dòng được nữa; muốn sửa sai phải có cơ chế điều chỉnh riêng (chưa triển khai). Idempotency key của request được lưu trong `prescription_dispense_requests` kèm kết quả phân bổ, nên gọi lại cùng key trả về y nguyên kết quả cũ thay vì trừ tồn lần hai. `Visit.status` không đổi khi trừ tồn — việc chốt/version hóa Visit vẫn thuộc Story 3.5, chưa triển khai.

## Nhắc lịch tái khám (Story 5.3)

Module riêng `src/server/reminders/` (không nằm trong `clinical`, tương tự cách `inventory-alert` tách khỏi `inventory` core), đọc `Visit.revisitDate` để tạo 2 nhóm nhắc hẹn.

**API:** `GET /api/reminders/revisits` → `{ clinicDate, dueToday: RevisitReminder[], overdue: RevisitReminder[], total }`.

- **Ứng viên:** mọi `Visit` có `revisitDate` khác null trong 365 ngày gần nhất tính tới ngày phòng khám hiện tại (`PrismaRevisitReminderRepository.listCandidates`) — đủ phủ hết nhóm `OVERDUE` mà không quét toàn bảng; quá hạn lâu hơn mức này coi như không còn hữu ích để nhắc.
- **Đã xử lý (ẩn khỏi cả 2 nhóm):** bệnh nhân có **bất kỳ** `Visit` nào khác với `visitDate` sau `revisitDate` của lịch hẹn đang xét — không cần đúng là lượt tái khám, chỉ cần có quay lại khám là coi như xong. Xác định bằng cách lấy `visitDate` lớn nhất của bệnh nhân (`groupBy` theo `patientId`) rồi so sánh.
- **Cần nhắc hôm nay** (`DUE_TODAY`): `revisitDate - 2 ngày == ngày phòng khám hôm nay` (so sánh chuỗi `YYYY-MM-DD`, tính theo `CLINIC_TIME_ZONE`, không theo giờ server).
- **Quá hạn** (`OVERDUE`): `revisitDate < ngày phòng khám hôm nay` và chưa xử lý. `overdueDays` là số ngày đã trôi qua kể từ `revisitDate`.
- Một `Visit` chỉ rơi vào đúng 1 trong 2 nhóm hoặc không nhóm nào (chưa tới ngày nhắc) — `groupForRevisit()` trả `null` cho trường hợp đó.
- Chọn một dòng trong danh sách mở `/visits?visitId=...` để vào đúng lượt khám tạo ra lịch hẹn.
