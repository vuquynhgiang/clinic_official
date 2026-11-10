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
- **Ngày hẹn tái khám** (`revisitDate`, ngày lịch, tùy chọn): khi tạo, bỏ trống nghĩa là không hẹn (lưu `null`). Khi sửa, **phải phân biệt rõ 3 trạng thái**: thiếu field trong body = giữ nguyên giá trị cũ (theo đúng cơ chế partial-update chung của update endpoint); gửi `null` tường minh = xóa ngày hẹn; gửi chuỗi `YYYY-MM-DD` = đặt/đổi ngày hẹn. Chuông thông báo trên shell (trước đây là trang `/reminders`, đã bỏ) đọc field này để nhắc lịch tái khám — xem chi tiết luồng ở phần "Nhắc lịch tái khám" cuối file.
- **Sửa:** chỉ khi lượt khám còn `DRAFT` (`updateMany ... where status = DRAFT` để chống race). Được đổi bệnh nhân, ngày khám và các trường nội dung.
- **Danh sách:** tìm theo mã hồ sơ, họ tên hoặc số điện thoại; sắp theo ngày khám mới nhất; phân trang.
- **Vị trí cơ thể** (`bodySites`: `[{ regionCode, side }]`): đánh dấu khớp/cột sống/vùng bụng liên quan, **bổ sung** cho ô chẩn đoán tự do chứ không thay thế (không tự chèn vào chẩn đoán, chỉ giữ một nguồn dữ liệu).
  - Danh mục vùng cố định trong `src/shared/body-regions.ts` (dùng chung server và UI): khớp chi trên/dưới (có trái/phải), 4 đoạn cột sống, bụng **9 vùng** (tên đã chứa phải/trái nên `side = NONE`), ngực, đầu-cổ, vùng khác. Mã vùng là khóa lưu DB nên không đổi nghĩa hay xóa mã đã dùng.
  - Quy tắc: khớp bắt buộc `LEFT`/`RIGHT`; cột sống/bụng/khác dùng `NONE`; tối đa 30 vị trí; trùng bị loại, thứ tự chuẩn hóa theo danh mục.
  - Khi tạo: thiếu hoặc `null` = không có vị trí. Khi sửa: thiếu field = giữ nguyên; mảng (kể cả rỗng) hoặc `null` = thay toàn bộ. Chỉ sửa được khi lượt khám còn `DRAFT`, ghi trong cùng transaction với phần còn lại.
  - `bodySites` được đưa vào hash idempotency chỉ khi không rỗng, nên các khóa idempotency đã lưu trước đây vẫn khớp.
- **Lịch sử theo vị trí:** `GET /api/clinical/patients/:id/body-sites[?excludeVisitId=]` → `{ clinicDate, items: [{ regionCode, side, label, count, lastVisitDate, daysSinceLast, visits[] }] }`; không tính lượt khám `CANCELLED`; `excludeVisitId` bỏ một lượt khám khỏi lịch sử (dùng khi đang sửa chính lượt đó); `daysSinceLast` tính theo ngày phòng khám (`CLINIC_TIME_ZONE`). Chỉ cung cấp số lần và ngày để bác sĩ tự đánh giá, không áp quy tắc giới hạn số mũi tiêm. UI hiển thị ở form phiếu khám (dưới sơ đồ chọn vị trí, đánh dấu "Đang chọn") và ở modal "Lịch sử khám" của bệnh nhân (`src/app/components/body-site-history.tsx`).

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
POST   /api/clinical/visits/:id/complete                       hoàn thành phiếu: trừ tồn kho theo FEFO và chốt phiếu/toa (header Idempotency-Key)
```

- Chỉ sửa được khi **cả** lượt khám và toa đều `DRAFT`. Repository khóa hai dòng bằng `SELECT ... FOR UPDATE OF p, v` trước khi ghi.
- Mỗi dòng lưu **snapshot** đơn vị cơ sở, hệ số quy đổi và đơn giá (`price` của thuốc) tại thời điểm kê. Đổi giá thuốc sau đó không ảnh hưởng toa đã kê.
- `quantityBase` là số lượng theo đơn vị cơ sở. Thành tiền dòng = `quantityBase × unitPriceSnapshot`.
- `notes` là ghi chú tự do theo từng dòng (vd cách dùng, liều lượng chi tiết), tối đa 500 ký tự, không bắt buộc.
- `prescriptions.total_amount` được tính lại và lưu sau mỗi thay đổi dòng — đây là **nguồn duy nhất** khi đọc (không tính lại từ các dòng ở tầng đọc), kèm validate chặn vượt giới hạn `Int32`.
- Không kê được thuốc đã ngừng sử dụng.
- **Mua ngoài** (`externalPurchase`, mặc định `false`): bệnh nhân mua thuốc ở hiệu thuốc ngoài. Dòng vẫn nằm trong toa nhưng **không trừ kho, không vào preview/phân bổ lô và không tính tiền** (`lineAmount = 0`, không cộng vào `totalAmount` toa và tổng tiền phiếu). Khi sửa dòng, thiếu field = giữ nguyên cờ.
- Preview FEFO (`/prescription/preview`) chỉ đề xuất lô và vị trí cho các dòng cần trừ kho, **không trừ tồn**, chỉ dùng để xem trước.
- **Hoàn thành phiếu** (`POST /api/clinical/visits/:id/complete`, UI nút "Hoàn thành phiếu" kèm hộp thoại xem trước lô) là đường **duy nhất** trừ tồn kho theo toa, và thực sự ghi ledger: chạy lại phân bổ FEFO trong cùng transaction Serializable (không dùng kết quả preview cũ, tránh race condition giữa lúc xem trước và lúc xác nhận), từ chối nếu không đủ tồn (`INSUFFICIENT_STOCK`), rồi ghi một dòng `XUAT` cho mỗi lô được phân bổ qua `postLedgerEntryInTransaction` và chuyển `Prescription.status` sang `CONFIRMED`. Sau khi `CONFIRMED`, toa bị khóa cứng — không thêm/sửa/xóa dòng được nữa; muốn sửa sai phải có cơ chế điều chỉnh riêng (chưa triển khai). Idempotency key của request được lưu trong `prescription_dispense_requests` kèm kết quả phân bổ, nên gọi lại cùng key trả về y nguyên kết quả cũ thay vì trừ tồn lần hai. Cùng transaction đó chuyển `Visit.status` sang `CONFIRMED` (hoàn thành, chính thức, khóa sửa) và ghi audit `VISIT_COMPLETED`. Toa rỗng hoặc chỉ có dòng mua ngoài vẫn hoàn thành được (không trừ kho); phiếu `DRAFT` có toa đã `CONFIRMED` từ quy trình cũ chỉ được chốt phiếu, **không trừ lần hai**. Thiếu tồn ở một dòng cần trừ thì không trừ gì và phiếu giữ `DRAFT`. Version hóa Visit vẫn thuộc Story 3.5.
- **Mở lại phiếu đã hoàn thành để chỉnh sửa** (`POST /api/clinical/visits/:id/reopen`, header `Idempotency-Key`, body `{ reason }` bắt buộc): cùng cơ chế hoàn kho như hủy (bút toán `NHAP` mới đúng lô/vị trí đã xuất, bút toán xuất cũ giữ nguyên) nhưng `Visit` và toa **trở về `DRAFT`** để sửa; lưu `reopen_reason`/`reopened_at` (lần gần nhất), audit `VISIT_REOPENED`. Các lần hoàn thành đã hoàn kho được đánh dấu `reverted` trong `prescription_dispense_requests` nên chu kỳ hoàn thành → mở lại → hoàn thành → mở lại không hoàn trùng; gọi lại **khóa hoàn thành cũ** sau khi mở lại bị từ chối (409) thay vì trả kết quả cũ. Hoàn thành lại chạy FEFO mới và chặn nếu thiếu tồn.
- **Hủy hẳn phiếu đã hoàn thành** (`POST /api/clinical/visits/:id/cancel`, header `Idempotency-Key`, body `{ reason }` bắt buộc ≤ 500 ký tự): chỉ áp dụng cho `Visit.status = CONFIRMED`, một lần duy nhất. Trong cùng transaction Serializable: ghi **bút toán `NHAP` mới** cho từng lô/vị trí đã xuất (lấy từ kết quả phân bổ đã lưu ở `prescription_dispense_requests`, nên đúng cả các phiếu hoàn thành bằng quy trình cũ), chuyển `Visit` và toa sang `CANCELLED`, lưu `cancel_reason`/`cancelled_at`/`cancelled_by`, ghi audit `VISIT_CANCELLED` (không chứa nội dung lâm sàng). **Sổ kho append-only**: bút toán xuất cũ giữ nguyên. Bước hoàn kho cố ý bỏ qua check vị trí/thuốc `active`. Phiếu đã hủy khóa sửa, không còn trong lịch sử theo vị trí, nhắc tái khám và doanh thu hôm nay. `GET /api/clinical/visits/:id/stock-deductions` liệt kê phần đã xuất (và `restored` nếu đã hoàn) để UI xem trước phần sẽ hoàn.

## Nhắc lịch tái khám (Story 5.3)

Module riêng `src/server/reminders/` (không nằm trong `clinical`, tương tự cách `inventory-alert` tách khỏi `inventory` core), đọc `Visit.revisitDate` để tạo 2 nhóm nhắc hẹn.

**API:** `GET /api/reminders/revisits` → `{ clinicDate, dueToday: RevisitReminder[], overdue: RevisitReminder[], total }`.

- **Ứng viên:** mọi `Visit` có `revisitDate` khác null trong 365 ngày gần nhất tính tới ngày phòng khám hiện tại (`PrismaRevisitReminderRepository.listCandidates`) — đủ phủ hết nhóm `OVERDUE` mà không quét toàn bảng; quá hạn lâu hơn mức này coi như không còn hữu ích để nhắc.
- **Đã xử lý (ẩn khỏi cả 2 nhóm):** bệnh nhân có **bất kỳ** `Visit` nào khác với `visitDate` sau `revisitDate` của lịch hẹn đang xét — không cần đúng là lượt tái khám, chỉ cần có quay lại khám là coi như xong. Xác định bằng cách lấy `visitDate` lớn nhất của bệnh nhân (`groupBy` theo `patientId`) rồi so sánh.
- **Cần nhắc hôm nay** (`DUE_TODAY`): `revisitDate - 2 ngày == ngày phòng khám hôm nay` (so sánh chuỗi `YYYY-MM-DD`, tính theo `CLINIC_TIME_ZONE`, không theo giờ server).
- **Quá hạn** (`OVERDUE`): `revisitDate < ngày phòng khám hôm nay` và chưa xử lý. `overdueDays` là số ngày đã trôi qua kể từ `revisitDate`.
- Một `Visit` chỉ rơi vào đúng 1 trong 2 nhóm hoặc không nhóm nào (chưa tới ngày nhắc) — `groupForRevisit()` trả `null` cho trường hợp đó.
- Chọn một dòng trong danh sách mở `/visits?visitId=...` để vào đúng lượt khám tạo ra lịch hẹn.

## Phòng chờ và chặng Thu ngân

Phòng chờ hiển thị dạng bảng theo chặng. Express: Chờ khám, Đang khám, Xong. Khi quy trình khám **bật chặng Thu ngân và không phải Express** (mẫu Gọn, Đầy đủ), thêm cột **Chờ thu ngân**: phiếu đã hoàn thành mà chưa có khoản thu hiệu lực. Vị trí bệnh nhân luôn **suy ra** từ số thứ tự, trạng thái phiếu khám và khoản thu, không có cột trạng thái riêng. Một lượt khám có thể có **nhiều khoản thu**: thu đủ, thu một phần (lần đầu phải xác nhận ghi nợ phần còn lại), ghi nợ toàn bộ (0 đồng, bắt buộc lý do), rồi thu nợ nhiều đợt ở màn **Công nợ** (`/debts`, quyền `payment.collect`, chỉ hiện khi bật chặng Thu ngân). Phiếu có khoản thu rời cột Chờ thu ngân; công nợ, đã thu, phải thu đều **tính ra** từ phiếu và các khoản thu. Thu tiền (`visit_payments`) không đụng kho: trừ kho vẫn chỉ xảy ra khi hoàn thành phiếu. Phiếu đã thu tiền không mở lại hay hủy được cho tới khi hủy khoản thu (có lý do). Mỗi khoản thu có tiền có số phiếu thu (`PTddMMyy-NNN`) và in được tại `/visits/:id/receipt` (chỉ in tiền đã thu; dòng thuốc mua ngoài không có trên phiếu). Đối soát cuối ngày dùng nguồn dữ liệu báo cáo **Thu ngân** (`payments`, quyền `dataset.payment`) với các mẫu hệ thống: đối soát hôm nay theo hình thức và theo người thu, phiếu thu chi tiết, **thực thu theo ngày**; nguồn **Công nợ** (`receivables`) có mẫu Công nợ còn lại. Các mẫu theo phiếu khám gọi là **doanh số** (phiếu hoàn thành), tách với **thực thu** (tiền đã nhận). Chặng Cấp thuốc và Cận lâm sàng chưa có.
