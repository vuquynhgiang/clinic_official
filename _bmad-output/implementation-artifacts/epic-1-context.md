# Epic 1 Context: Truy cập và vận hành phòng khám an toàn

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Tạo nền tảng truy cập an toàn cho bác sĩ chủ phòng khám: chỉ người được phép mới vào được dữ liệu phòng khám, phiên làm việc có giới hạn và có thể đăng xuất/đổi mật khẩu, còn các thao tác nhạy cảm có thể truy vết qua audit. Epic này là nền cho mọi route nghiệp vụ và tài liệu riêng tư ở các epic sau.

## Stories

- Story 1.1: Đăng nhập và quản lý phiên làm việc
- Story 1.2: App shell và điều hướng responsive
- Story 1.3: Audit thao tác quan trọng

## Requirements & Constraints

- Đăng nhập hợp lệ tạo session và chuyển đến Dashboard; đăng xuất phải chặn lại toàn bộ route nghiệp vụ và tài liệu riêng tư.
- Sai thông tin đăng nhập phải trả lỗi rõ ràng nhưng không tiết lộ tài khoản có tồn tại hay không.
- Session tự khóa sau tối đa 30 phút không hoạt động; truy cập sau khi hết hạn phải yêu cầu đăng nhập lại.
- Bác sĩ có thể đổi mật khẩu khi xác thực mật khẩu hiện tại; mật khẩu không được hiển thị, lưu dạng đọc được hoặc xuất hiện trong log. Đổi mật khẩu phải vô hiệu hóa các session cũ khác.
- Các sự kiện đăng nhập thất bại, đổi mật khẩu và thao tác đặc quyền phải audit tối thiểu 12 tháng; audit không ghi credential hoặc nội dung hồ sơ nhạy cảm.
- Mọi route nghiệp vụ và private asset phải kiểm tra session/authorization. V1 chỉ có một bác sĩ, chưa mở rộng role/permission nhiều người dùng.
- Thành công phải kiểm chứng được bằng test cho auth/session timeout, logout/private access, password change và audit contract.

## Technical Decisions

- Dùng modular monolith Next.js/TypeScript hiện có; capability `auth` sở hữu application service và boundary bảo mật.
- Authentication/session adapter còn là quyết định triển khai của Story 1.1; cần giữ port để adapter có thể thay đổi mà không làm lộ session logic vào UI.
- Session phải dùng clinic clock/timezone ở application boundary; dữ liệu lưu UTC, hiển thị theo múi giờ phòng khám.
- Log kỹ thuật và audit chỉ dùng actor, action code, object ID và correlation metadata cần thiết; không log password, secret, chẩn đoán hoặc số điện thoại đầy đủ.
- Không tự thêm multi-user RBAC, SSO, offline mode hoặc provider deployment vào story này.

## UX & Interaction Patterns

- Form đăng nhập tập trung, lỗi inline, không nói rõ username/email nào tồn tại. Có trạng thái loading, lỗi retry được và thông báo session hết hạn.
- Khi session hết hạn, giữ draft an toàn nếu có, yêu cầu đăng nhập lại và quay về đúng lượt khám; không submit mutation ngầm.
- Các control icon-only phải có accessible label; focus ring và keyboard order phải nhìn thấy, tương phản đạt yêu cầu.

## Cross-Story Dependencies

- Story 1.1 cung cấp session guard và auth context cho app shell, private assets và toàn bộ nghiệp vụ sau.
- Story 1.3 cần audit port/event contract; các story nghiệp vụ sau phải phát audit event qua contract này khi hoàn tất thao tác cần kiểm toán.
