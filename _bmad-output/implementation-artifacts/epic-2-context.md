# Epic 2 Context: Quản lý thuốc và tồn kho

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Xây nền dữ liệu thuốc và tồn kho đáng tin cậy cho phòng khám một bác sĩ: danh mục thuốc, quy cách, barcode, lô, vị trí, nhập kho, số dư, kiểm kê, điều chỉnh và cảnh báo. Mọi biến động phải truy nguyên được, không tạo tồn âm hoặc sửa lịch sử, để Epic 3 có thể lập toa và đề xuất FEFO an toàn.

## Stories

- Story 2.1: Quản lý danh mục thuốc
- Story 2.2: Quy cách, đơn vị và barcode
- Story 2.3: Quản lý kho, kệ, tầng và lô thuốc
- Story 2.4: Tạo và đóng phiên nhập kho
- Story 2.5: Xem tồn và thẻ kho
- Story 2.6: Kiểm kê và điều chỉnh tồn
- Story 2.7: Chuyển vị trí, hủy thuốc và trả nhà cung cấp
- Story 2.8: Cảnh báo hạn dùng, tồn thấp và báo cáo tồn

## Requirements & Constraints

- Thuốc có tên, mô tả/hoạt chất, đơn vị cơ sở, giá bán, ngưỡng tồn và trạng thái; thuốc ngừng sử dụng vẫn giữ lịch sử nhưng không được chọn trong giao dịch mới.
- Phân biệt tồn theo thuốc, lô và vị trí; mô hình ban đầu hỗ trợ một kho, một kệ và bốn tầng.
- Quy cách có hệ số quy đổi dương, hiệu lực theo thời gian; mọi biến động kho lưu theo đơn vị cơ sở và không làm thay đổi lịch sử khi cấu hình hiện tại đổi.
- Lô phải có số lô/hạn dùng hợp lệ; cảnh báo dùng clinic timezone và nhóm quá hạn, hôm nay, còn hạn trong 90 ngày.
- Không ghi trực tiếp số dư; mọi mutation đi qua `INVENTORY_LEDGER` append-only và cập nhật số dư trong cùng transaction.
- Lệnh đóng phiên/điều chỉnh phải idempotent; retry không tạo ledger trùng, lỗi không để lại thay đổi một phần và không tạo tồn âm.
- Dữ liệu production trước Cutover vẫn thuộc AppSheet/Google Sheets; story chỉ triển khai database Web development/test, không tự ghi production.

## Technical Decisions

- Giữ modular monolith Next.js/Prisma/PostgreSQL và phân tách domain/application/adapter như inventory hiện có.
- `Medicine` là aggregate danh mục; không hard-delete khi đã có lịch sử. Các field dereference/tính lại dùng query/backend computation, không lưu cột dư thừa.
- `InventoryLedger` là nguồn sự kiện append-only; `StockByLocation` là số dư được cập nhật nguyên tử, không phải entry point nghiệp vụ.
- Command inventory cần actor từ session, idempotency key và request fingerprint; mọi transaction dùng application clock/clinic timezone khi liên quan ngày.
- FEFO thuộc Epic 3 nhưng phải tiêu thụ model lô/vị trí và đơn vị cơ sở ổn định từ Epic 2.

## UX & Interaction Patterns

- Dùng app shell hiện có, route `Thuốc & kho`, bảng dữ liệu density cao, filter rõ và trạng thái text không chỉ dựa vào màu.
- CRUD danh mục dùng form có label luôn hiển thị, validate inline, empty state có hành động tạo mới; thuốc inactive có badge rõ và không xuất hiện trong selector giao dịch mới.
- Các thao tác ảnh hưởng tồn/đóng phiên/điều chỉnh cần summary trước xác nhận, disable duplicate submit và thông báo lỗi có thể xử lý.

## Cross-Story Dependencies

- Story 2.1 cung cấp danh mục cho quy cách/barcode, lô và mọi selector giao dịch sau.
- Story 2.2 phải ổn định quy đổi trước khi nhập kho và kê toa; Story 2.3 phải ổn định lô/vị trí trước khi đóng phiên nhập.
- Stories 2.4–2.7 dùng chung ledger repository, transaction boundary và audit contract từ Epic 1.
- Story 2.8 đọc số dư/lô đã chuẩn hóa; Epic 3 dùng kết quả tồn/lô/vị trí để tính FEFO, không tự tạo nguồn tồn khác.
