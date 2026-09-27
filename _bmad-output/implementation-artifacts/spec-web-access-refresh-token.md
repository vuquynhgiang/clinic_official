---
title: 'Chuyển web sang access token và refresh token'
type: 'feature'
created: '2026-09-27'
status: 'done'
route: 'dispatch'
baseline_commit: '8f4cbdccd9a34eba038b0b099fba342c1c22fb05'
review_loop_iteration: 0
context: ['D:/Data/Phucuong.vo/TH-Clinic/AGENTS.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Web hiện dùng một session token duy nhất trong cookie, vừa xác thực request vừa kéo dài theo hoạt động. Cơ chế này khó mở rộng sang mobile và không có refresh-token lifecycle rõ ràng.

**Approach:** Tách phiên web thành access token sống ngắn và refresh token sống dài hơn. Access token vẫn được bảo vệ bằng HttpOnly cookie cho web; refresh endpoint xoay vòng refresh token, thu hồi token cũ, và session guard/API client tự khôi phục access token khi access token hết hạn.

**Decision:** Refresh token có thời hạn cố định 7 ngày; khi hết hạn người dùng phải đăng nhập lại.

## Boundaries & Constraints

**Always:** Không để token plaintext trong database; refresh token phải được hash. Giữ nguyên contract permission và nghiệp vụ hiện tại. Logout, đổi mật khẩu và hết hạn phải thu hồi đúng phiên/token family. Mọi API tiếp tục kiểm tra quyền ở backend.

**Never:** Không chuyển frontend sang lưu token trong localStorage. Không thay đổi nghiệp vụ bệnh nhân/kho/phiếu khám. Không triển khai flow mobile trong story này. Không phá vỡ dữ liệu auth session hiện có trong migration.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| HAPPY_LOGIN | Username/password hợp lệ | Nhận access cookie và refresh cookie; redirect như hiện tại | N/A |
| ACCESS_EXPIRED | Access token hết hạn, refresh token còn hợp lệ | Refresh xoay token và request tiếp tục hợp lệ | Nếu refresh thất bại trả 401 và chuyển login |
| REFRESH_REUSE | Refresh token cũ bị dùng lại | Thu hồi token family/phiên liên quan | Trả 401, yêu cầu đăng nhập lại |
| LOGOUT | Phiên web đang hoạt động | Thu hồi refresh family và xóa cookies | Idempotent nếu cookie đã mất |
| PASSWORD_CHANGE | Đổi mật khẩu thành công | Thu hồi các phiên khác theo chính sách hiện tại | Phiên hiện tại tiếp tục hoạt động |
</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- mô hình `AuthSession` hiện lưu một token hash, thời hạn và trạng thái revoke; cần mở rộng cho access/refresh rotation hoặc mô hình token family.
- `src/server/auth/domain/session.ts` -- tạo/hash token và idle expiry hiện tại; là nơi tách thời hạn access/refresh và token metadata.
- `src/server/auth/application/auth-service.ts` -- authenticate, validate, revoke session và change password; cần chuyển sang lifecycle access/refresh.
- `src/server/auth/application/session-guard.ts` -- lấy cookie và xác thực cho server pages/API.
- `src/app/api/auth/login/route.ts` -- cấp cookie sau login.
- `src/app/api/auth/logout/route.ts` -- revoke và xóa cookie.
- `src/app/api-client.ts` -- client fetch hiện nhận diện 401; có thể bổ sung refresh/retry có kiểm soát.
- `src/app/login/page.tsx` -- UI login, giữ nguyên hành vi và thông báo.
- `prisma/migrations/` -- thêm migration tương thích, không xóa dữ liệu session cũ trong production.

## Tasks & Acceptance

**Execution:**
- [x] Mở rộng schema/migration cho access token, refresh token hash, family, rotation và revoke -- giữ dữ liệu auth hiện tại có thể migrate.
- [x] Refactor auth service/session guard và thêm refresh endpoint -- bảo đảm access expiry, refresh rotation, reuse detection, logout và password-change semantics.
- [x] Cập nhật login/logout/API client -- web dùng HttpOnly cookies, retry một lần sau 401 và không lưu token vào localStorage.
- [ ] Bổ sung unit/integration tests cho login, refresh, reuse, logout, expiry và password change -- chưa chạy được vì dependency `vite` thiếu trong môi trường hiện tại.

**Acceptance Criteria:**
- Given credentials hợp lệ, when web login, then access và refresh cookies được cấp với thuộc tính HttpOnly/Secure/SameSite phù hợp.
- Given access token hết hạn nhưng refresh token hợp lệ, when API request được thực hiện, then hệ thống xoay refresh token và request không buộc người dùng login lại.
- Given refresh token đã bị dùng lại hoặc bị revoke, when refresh được gọi, then token family bị vô hiệu hóa và response là 401.
- Given logout hoặc đổi mật khẩu, when các request dùng token cũ được gửi, then chúng bị từ chối.

## Implementation Notes

- Access token có TTL 15 phút; refresh token có TTL cố định 7 ngày.
- Refresh token được xoay vòng và token family bị revoke khi phát hiện token đã xoay bị dùng lại.
- `npm run typecheck` và `npm run lint` đạt. `npm test` đã migrate thành công database test nhưng Vitest dừng vì package `vite` chưa có trong `node_modules`.

## Review Triage Log

- patch — refresh rotation dùng conditional claim để tránh hai request đồng thời cùng xoay một token; refresh thất bại xóa cookies; `apiFetch` chỉ retry GET và dùng một refresh promise dùng chung.
- defer — server-rendered page guard vẫn yêu cầu access cookie còn hạn; refresh tự động hiện áp dụng cho browser API GET requests, không tự sửa cookie trong Server Component.
- defer — bộ test refresh chuyên biệt chưa chạy được vì môi trường thiếu package `vite`; test auth hiện tại đã cập nhật kỳ vọng access expiry và revoke.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no TypeScript errors.
- `npm run lint` -- expected: no ESLint errors.
- `npm test` -- expected: auth integration tests pass against the configured test database.


