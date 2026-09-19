# Đối soát nguồn kiến trúc với PRD — TH Clinic Web

## Phạm vi đối soát

Tài liệu này đối chiếu nguồn kiến trúc hiện trạng/chuyển đổi với PRD và addendum để tìm các capability, quy tắc nghiệp vụ và guardrail chưa được bảo toàn hoặc đang mâu thuẫn. Đây là báo cáo review; không thay đổi nội dung PRD.

### Input

1. `thclinic.md`
2. `_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md`
3. `_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/addendum.md`

## Kết luận

PRD đã bao phủ phần lớn năng lực nghiệp vụ lõi và bổ sung guardrail mạnh hơn cho tồn kho, versioning, bảo mật và cutover. Tuy nhiên, năm điểm dưới đây vẫn cần quyết định hoặc đặc tả downstream trước khi có thể khẳng định Web thay thế đầy đủ AppSheet. Hai điểm là capability parity bị thiếu, hai điểm là hợp đồng dữ liệu chưa khép kín và một điểm là mâu thuẫn kiến trúc/bảo mật cần tuyên bố phương án thắng.

## Gap 1 — Chưa có yêu cầu hỗ trợ mobile web để đạt parity với AppSheet

**Nguồn kiến trúc:** `thclinic.md:7-11` xác định giao diện hiện tại có cả Web và Mobile.

**PRD/addendum:** `prd.md:427-429` chỉ yêu cầu laptop/desktop và tablet. `prd.md:477` loại ứng dụng mobile native khỏi V1, nhưng không nói mobile web responsive có nằm trong phạm vi hay không.

**Khoảng trống:** Việc loại native app là hợp lý, nhưng không đồng nghĩa với việc loại màn hình điện thoại. Nếu bác sĩ đang dùng AppSheet trên điện thoại để xem hồ sơ, chụp/đính kèm ảnh siêu âm, quét barcode hoặc kiểm tra cảnh báo, Web hiện chưa có acceptance criterion bảo đảm các luồng này sử dụng được trên viewport điện thoại.

**Hệ quả:** Web có thể đạt toàn bộ FR nhưng vẫn không thay được một kênh vận hành hiện có của AppSheet, làm hỏng mục tiêu cutover hoàn toàn.

**Cần bổ sung downstream:** Chốt một trong hai quyết định trước UX:

- Mobile web responsive là bắt buộc cho những luồng cụ thể; ghi rõ viewport tối thiểu và acceptance test.
- Mobile không phải kênh vận hành của phòng khám; ghi rõ waiver có chủ phòng khám xác nhận.

## Gap 2 — Quy tắc bỏ cột dereference chưa khép kín với yêu cầu lịch sử/PDF bất biến

**Nguồn kiến trúc:** `thclinic.md:15-16` đặt guardrail loại bỏ dữ liệu dereference/trùng lặp. `thclinic.md:31-40` yêu cầu không lưu `Address`, `DayOfBirth`, `Name`, `Gender`, `Phone` trong giao dịch mới mà lấy qua quan hệ với `Patients`.

**PRD/addendum:** `prd.md:114-120` yêu cầu lịch sử ổn định; `prd.md:148-155` snapshot nội dung, giá và tổng tiền; `prd.md:166-172` yêu cầu PDF cũ tái tạo giống bản đã phát hành. PRD không nói danh tính/thông tin hành chính bệnh nhân trên bản đã chốt được lấy từ dữ liệu hiện tại, snapshot có version hay cố định trong artifact PDF.

**Khoảng trống:** Nếu luôn `JOIN` bệnh nhân hiện tại, sửa tên, địa chỉ hoặc ngày sinh có thể làm bản xem lịch sử/PDF tái tạo khác bản đã phát hành. Nếu snapshot các trường đó trực tiếp vào `Transactions`, thiết kế lại vi phạm guardrail không nhân bản cột dereference của nguồn kiến trúc.

**Hệ quả:** Kiến trúc sư có thể chọn hai cách triển khai trái nhau; một cách làm sai lịch sử, cách còn lại làm schema quay về mô hình dữ liệu trùng lặp mà tài liệu nguồn yêu cầu loại bỏ.

**Cần bổ sung downstream:** Kiến trúc phải tuyên bố chiến lược rõ ràng, ưu tiên một trong các mô hình không mâu thuẫn:

- Patient revision/version entity và Lượt khám tham chiếu revision đã chốt.
- Artifact PDF đã phát hành là bất biến; màn hình lịch sử phân biệt dữ liệu bệnh nhân hiện tại với dữ liệu in tại thời điểm phát hành.
- Snapshot có chủ đích trong một cấu trúc versioned/audit payload, không khôi phục các cột dereference như dữ liệu vận hành có thể sửa.

Đồng thời phải ghi guardrail tổng quát: không lưu các giá trị suy ra như `Month`, `Year`, số ngày đến hạn hoặc quan hệ ngược; tính bằng query/backend khi đọc.

## Gap 3 — Luồng PDF chưa bảo toàn parity và có mâu thuẫn về URL truy cập

**Nguồn kiến trúc:** `thclinic.md:55-63` mô tả thao tác “Lưu & In”, payload sang automation/thư viện nội bộ, template hai cột chữ–hình, render HTML/Tailwind, tên file theo `[Name] - L[TranID].pdf`, lưu object storage và trả public URL.

**PRD/addendum:** `prd.md:166-172` chỉ yêu cầu xem trước/in/tải PDF từ phiên bản đã chốt. `addendum.md:53-58` hoãn layout và storage cho kiến trúc/UX. `prd.md:439-441` lại cấm URL tệp công khai vĩnh viễn.

**Khoảng trống:** Chưa có acceptance criterion cho bố cục hai cột, cách đặt/nhận diện file, thời điểm generate, xử lý lỗi generate, retry idempotent và việc một lần điều chỉnh tạo artifact mới hay thay artifact cũ. Cụm “public URL” trong nguồn kiến trúc còn mâu thuẫn trực tiếp với NFR-8.

**Hệ quả:** Release B có thể có một PDF kỹ thuật hợp lệ nhưng không thay được phiếu kết quả AppSheet đang dùng; hoặc triển khai public object URL làm lộ dữ liệu y khoa.

**Cần bổ sung downstream:** Giữ NFR-8 là quyết định thắng: object private, truy cập sau xác thực hoặc bằng signed URL ngắn hạn. Trước UX/architecture Release B, phải có contract PDF gồm trigger, trạng thái `PENDING/READY/FAILED`, retry idempotent, liên kết version, immutable artifact, quy tắc tên/ID và golden-template test cho layout hai cột.

## Gap 4 — Chưa có hợp đồng chuẩn hóa số điện thoại cho tìm kiếm, chống trùng và migration

**Nguồn kiến trúc:** `thclinic.md:18-22` cho thấy dữ liệu hiện tại có công thức `MobilePhone = "0" & TEXT([Phone])`, tức số điện thoại nguồn có nguy cơ mất số 0 đầu hoặc tồn tại ở nhiều biểu diễn.

**PRD/addendum:** `prd.md:105-112` cho phép tìm và cảnh báo trùng theo số điện thoại. `prd.md:390-396` yêu cầu nhập dữ liệu idempotent nhưng không định nghĩa canonical format hay quy tắc chuyển đổi trường `Phone`/`MobilePhone`.

**Khoảng trống:** Chưa xác định lưu số điện thoại dưới kiểu chuỗi nào, cách xử lý `0`, `+84`, khoảng trắng/dấu chấm, số thiếu hoặc dữ liệu Sheet đã bị ép kiểu số. Cũng chưa nói tìm kiếm và duplicate detection dùng raw value hay normalized value.

**Hệ quả:** Migration có thể đổi sai số liên hệ, tìm kiếm không ra bệnh nhân cũ hoặc tạo hồ sơ trùng dù FR-3 được triển khai đúng theo dữ liệu đã nhập.

**Cần bổ sung downstream:** Định nghĩa một phone normalization contract trước mapping migration: giữ raw source để đối soát, lưu canonical string, quy tắc chuyển `+84`/`0`, không suy diễn khi dữ liệu mơ hồ, và dùng normalized value cho search/duplicate candidate. Thêm fixture migration cho số mất `0`, có mã quốc gia, rỗng và dữ liệu không hợp lệ.

## Gap 5 — Migration chưa quyết định số phận bảng `Config` và semantics thông báo

**Nguồn kiến trúc:** `thclinic.md:15-16` nói hệ thống nguồn có năm bảng; `thclinic.md:48-51` xác định `Config` có semantics cho `Date = TODAY() + 1` và `Count = COUNT(Notification)`.

**PRD/addendum:** `prd.md:390-396` chỉ nêu Bệnh nhân, Lượt khám, Danh mục thuốc, “dữ liệu liên quan” và số dư đầu kỳ. `addendum.md:45-51` liệt kê mapping nhưng không nhắc `Config`. PRD có dashboard/cảnh báo, song không tuyên bố `Config` được migrate, thay thế bằng cấu hình hệ thống mới hay chủ động loại bỏ.

**Khoảng trống:** Chưa có disposition cho một trong năm bảng gốc và chưa truy vết hai semantics của nó sang capability mới. `Date + 1` có thể là workaround của AppSheet và không nên sao chép, nhưng phải được giải thích/kiểm chứng. `Notification Count` có thể đã được FR-32/FR-33 thay thế, nhưng chưa có mapping chứng minh parity.

**Hệ quả:** Checklist “đã migrate đủ năm bảng” không thể kiểm chứng; một quy tắc cấu hình hoặc chỉ báo đang được vận hành có thể biến mất âm thầm sau Cutover.

**Cần bổ sung downstream:** Tạo source-to-target disposition cho đủ năm bảng và từng formula quan trọng: `migrate`, `recompute`, `replace` hoặc `retire-with-approval`. Với `Config`, ghi rõ owner, replacement capability và test parity; không sao chép máy móc công thức `TODAY() + 1` nếu chưa xác định mục đích nghiệp vụ.

## Quyết định review

PRD không có mâu thuẫn nền tảng với hướng chuyển đổi Web/PostgreSQL và các guardrail tồn kho đã được bảo toàn tốt. Tuy vậy, năm gap trên cần được đóng trong architecture/UX/migration specification trước khi chia story cuối cùng cho Release B–C. Gap 2 và Gap 3 là quyết định kiến trúc bắt buộc; Gap 1, Gap 4 và Gap 5 là điều kiện để tuyên bố thay thế AppSheet đầy đủ.
