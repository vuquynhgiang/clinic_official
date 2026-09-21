# Epic 3 Context: Hồ sơ bệnh nhân, khám/siêu âm, toa thuốc và phiếu in

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Bác sĩ có thể hoàn tất một lượt khám khép kín trên Web: tìm hoặc tạo đúng bệnh nhân, ghi nội dung khám/siêu âm và ảnh, lập toa gắn với lượt khám, xem giá trị và tồn khả dụng, chốt phiên bản bất biến, xác nhận phát thuốc thủ công và tạo tài liệu in/PDF đúng phiên bản. Epic này nối hồ sơ lâm sàng với toa, kho, doanh thu và tài liệu mà không nhập lại dữ liệu hoặc làm mất lịch sử; AppSheet/Google Sheets vẫn là production source of truth cho đến khi giai đoạn migration được nghiệm thu.

## Stories

- Story 3.1: Tìm và tạo hồ sơ bệnh nhân
- Story 3.2: Tạo workspace lượt khám và toa thuốc thuộc lượt khám
- Story 3.3: Ghi nội dung khám và toa thuốc nháp
- Story 3.4: Kiểm tra tồn và đề xuất FEFO trong toa thuốc
- Story 3.5: Gắn ảnh và chốt phiên bản lượt khám
- Story 3.6: Xác nhận phát thuốc thủ công từ toa đã chốt
- Story 3.7: Tạo preview và in phiếu khám/toa thuốc

## Requirements & Constraints

- Tìm bệnh nhân theo tên, điện thoại hoặc mã; kết quả phải đủ nhận diện, cảnh báo khả năng trùng trước khi tạo, và giữ giá trị điện thoại nguồn cùng dạng chuẩn hóa để tìm kiếm.
- Lượt khám hỗ trợ lưu nháp và tiếp tục; nội dung tối thiểu gồm lý do khám, triệu chứng, dấu hiệu, chẩn đoán, kết luận, khuyến nghị và mẫu siêu âm/ảnh theo template đã duyệt. Nháp không ghi doanh thu hoặc biến động tồn.
- Toa phải thuộc đúng lượt khám/version, hiển thị quy cách, liều dùng, hướng dẫn, số lượng, đơn giá và tạm tính. Số lượng phải quy đổi rõ về đơn vị cơ sở trước khi chốt; giá và hệ số được snapshot.
- FEFO chỉ đề xuất lô còn hạn, hợp lệ và đủ tồn; có thể chia nhiều lô/vị trí, nêu phần thiếu và lý do ngoại lệ. Preview không ghi ledger. Phát thuốc V1 luôn do người dùng xác nhận thủ công.
- Chốt phải nguyên tử: snapshot nội dung, patient revision/mẫu, toa, giá và tổng tiền; version đã chốt không sửa trực tiếp. Ảnh/tệp và PDF là dữ liệu riêng tư, chỉ truy cập sau xác thực.
- Phân biệt rõ `Visit` và `Version`: mỗi lần bệnh nhân đến khám tạo một `Visit` mới; lần đầu là khám ban đầu, các Visit hoàn thành tiếp theo được đánh số tái khám. `Version` chỉ là bản chỉnh sửa kế tiếp của cùng một Visit sau khi bản trước đã chốt, không làm tăng số lần tái khám. Bản nháp được sửa trực tiếp; bản đã chốt bất biến và bản sửa phải tạo version kế nhiệm.
- In/PDF phải do lệnh người dùng khởi tạo, preview trước khi in/tải, map đúng template và version; lỗi phải giữ dữ liệu, báo rõ và cho retry. Artifact lưu có trạng thái `PENDING`, `READY`, `FAILED` nếu có lưu file.
- Đáp ứng responsive 360px–desktop, keyboard/focus và WCAG 2.2 AA; các mutation tồn/doanh thu phải atomic, idempotent, không tồn âm và có test PostgreSQL production-like. Thao tác chốt, phát, in/tải tài liệu và thay đổi hồ sơ phải audit theo actor/thời điểm/action/object, không log dữ liệu nhạy cảm.

## Technical Decisions

- Dùng modular monolith ports-and-adapters: route/server action mỏng, application service điều phối, domain giữ invariant, Prisma/PostgreSQL chỉ ở adapter. Ownership chính là `clinical`, `prescription`, `inventory`, `revenue`, `documents` và audit boundary.
- Tách state của visit, prescription và dispense: `DRAFT` sửa được; `CONFIRMED` bất biến; chỉnh sửa sau chốt tạo version mới có quan hệ kế nhiệm, không ghi đè version hoặc artifact cũ. Chốt toa đưa toa sang trạng thái chờ phát; phát là command riêng.
- Số lần tái khám là thuộc tính dẫn xuất từ lịch sử các `Visit` đã hoàn thành của bệnh nhân; không đếm bản nháp và không đếm thêm khi tạo version. UI hiển thị riêng `Tái khám lần N` và `Version M` để tránh nhập nhằng.
- `prescription` gọi application port của `inventory` để preview/dispense; không ghi trực tiếp `STOCK_BY_LOCATION`. Khi xác nhận phát, backend đọc lại và tính FEFO trong cùng transaction với ledger, số dư và idempotency result; cùng key/cùng payload trả kết quả cũ, payload khác bị conflict.
- Dùng clinic clock `Asia/Ho_Chi_Minh`, lưu thời gian UTC, tiền là integer VND. Lịch sử dùng version/snapshot có chủ đích, không dùng cột dereference hoặc giá hiện tại để tái dựng dữ liệu cũ.
- Tài liệu dùng document/template-renderer port; artifact gắn `visitVersionId` và template version, object storage private với signed access ngắn hạn. Không dùng AppSheet Bot/background trigger để tạo tài liệu hoặc tự động phát thuốc.

## UX & Interaction Patterns

Áp dụng token từ design system/UX spine, shadcn/ui và Tailwind; clinical blue làm trục, trạng thái luôn có text chứ không chỉ màu, icon SVG có accessible label. App shell dùng sidebar từ `lg`, Sheet/icon rail dưới `lg`, form một cột trên mobile và primary action phù hợp.

Clinical form có label thật, validation inline, giữ dữ liệu khi lỗi và focus lỗi đầu tiên. Patient search có debounce và empty state kèm CTA tạo mới. Prescription/FEFO hiển thị thuốc, lô, hạn, vị trí, số lượng và tổng; preview phát không tạo side effect. Dialog xác nhận nêu rõ tác động tồn/doanh thu; disable double-submit, retry an toàn. Preview tài liệu phải ghi rõ loại tài liệu, version, ngày và alt text cho ảnh; loading/empty/error/success/print-failed có feedback và retry.

## Cross-Story Dependencies

- Phụ thuộc Epic 1 cho session, authorization và audit port; phụ thuộc Epic 2 cho danh mục/quy đổi thuốc, lô/vị trí, tồn và ledger mutation path.
- Trong epic, 3.1 cung cấp patient context cho 3.2–3.3; 3.2–3.3 tạo visit/prescription draft cho 3.4–3.5; 3.5 là điều kiện cho 3.6 và 3.7.
- 3.6 phải giữ contract ledger/idempotency của Epic 2 và là nền cho Epic 4 điều chỉnh/hoàn thuốc; mọi sửa sau chốt không mở lại trực tiếp dữ liệu của Epic 3.
