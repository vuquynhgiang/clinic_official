---
title: 'Story 1.1 - Đăng nhập và quản lý phiên làm việc'
type: 'feature'
created: '2026-09-19'
status: 'done'
route: 'dispatch'
baseline_commit: 'dd80d8cabc103027bae9ef271c39747f23e36c6d'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-1-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Dự án hiện chưa có capability auth/session, trong khi mọi dữ liệu bệnh nhân, tài liệu và route nghiệp vụ phải chỉ dành cho bác sĩ đã xác thực.

**Approach:** Xây authentication tối thiểu cho một bác sĩ bằng session opaque lưu phía server, cookie bảo mật và mật khẩu hash; cung cấp login/logout, timeout, đổi mật khẩu và guard cho private route/API. Giữ boundary adapter để provider có thể thay đổi sau này.

## Boundaries & Constraints

**Always:** Không lộ tài khoản tồn tại khi login sai; không lưu/log mật khẩu hoặc secret; session timeout tối đa 30 phút không hoạt động; logout và đổi mật khẩu phải vô hiệu hóa session phù hợp; private route/API kiểm tra session; audit event không chứa dữ liệu nhạy cảm; dùng UTC storage và clinic clock ở application boundary.

**Never:** Không thêm multi-user RBAC/SSO/offline mode; không tích hợp provider triển khai bên ngoài; không sửa logic inventory; không cho client tự quyết định session hợp lệ; không ghi password/token vào response hoặc log.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|----------------------------|----------------|
| HAPPY_PATH | Tài khoản hợp lệ + mật khẩu đúng | Tạo session, set cookie bảo mật, redirect Dashboard | N/A |
| INVALID_CREDENTIALS | Email/tên đăng nhập hoặc mật khẩu sai | Không phân biệt account tồn tại; không tạo session | Lỗi chung, retry được |
| EXPIRED_SESSION | Cookie/session quá 30 phút không hoạt động | Chặn route nghiệp vụ, yêu cầu login lại | Giữ draft an toàn nếu có; không submit mutation |
| LOGOUT | Session hợp lệ | Revoked session và private route không truy cập được | Idempotent nếu gọi lại |
| CHANGE_PASSWORD | Mật khẩu hiện tại đúng, mật khẩu mới hợp lệ | Đổi hash, revoke session cũ khác, ghi audit | Không thay đổi nếu validate/transaction thất bại |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- schema hiện chỉ có inventory; thêm các model auth/audit mà không thay đổi bảng inventory.
- `src/server/db/prisma.ts` -- factory Prisma dùng adapter PostgreSQL; tái sử dụng cho auth repository.
- `src/app/api/inventory/ledger/route.ts` -- ví dụ HTTP route và boundary server hiện có; không sửa ngoài phần guard dùng chung nếu thật sự cần.
- `src/server/inventory/**` -- mẫu phân tách domain/application/adapter; không thay đổi trong story này.
- `package.json` -- Next 16.3.5, React 19.3.0, Prisma 7.10.0, TypeScript 6; chưa có auth dependency.
- `AGENTS.md` -- quy tắc bảo mật, source of truth, kiểm thử và discipline cần tuân thủ.

## Tasks & Acceptance

**Execution:**
- [x] Thêm schema/migration cho doctor credential, session và audit event; thêm unique/index/expiry cần thiết mà không đụng inventory.
- [x] Tạo auth domain/application/adapter với hash mật khẩu bằng primitive an toàn của Node hoặc dependency tối thiểu, opaque session token được hash khi lưu, timeout 30 phút và revoke.
- [x] Tạo login/logout/change-password route và session guard tối thiểu cho private API; response không lộ credential/token.
- [x] Tạo màn hình login tối giản và Dashboard placeholder có trạng thái session; giữ style có thể nối vào app shell Story 1.2.
- [x] Viết integration/unit tests cho happy path, lỗi đăng nhập, timeout, logout, đổi mật khẩu và audit không chứa secret.

**Acceptance Criteria:**
- Given tài khoản hợp lệ, when đăng nhập, then session được tạo và Dashboard mở được.
- Given thông tin sai, when submit, then lỗi không phân biệt account tồn tại và không tạo session.
- Given session quá 30 phút không hoạt động, when gọi private route, then nhận yêu cầu đăng nhập lại.
- Given logout hoặc đổi mật khẩu, when dùng session đã bị revoke, then private route bị từ chối.
- Given audit event auth, when lưu, then có actor/action/object/time/correlation cần thiết nhưng không có password, token hoặc hồ sơ nhạy cảm.

## Implementation Notes

Đã triển khai schema/migration `20260919000000_auth`, auth service dùng `crypto.scrypt`, session token chỉ lưu dạng SHA-256, cookie HttpOnly/SameSite và các route login/logout/session/change-password. Đã thêm `npm run auth:seed` để tạo/cập nhật tài khoản bác sĩ từ environment variables; không seed credential mặc định trong migration.

Verification: `npm run typecheck`, `npm run lint`, `npm run build`, auth tests và `npm test` đều pass. Full test chạy sau khi khởi động `db`/`db-test`; migration auth đã apply trên database test. Git index không cho tạo `index.lock`, nên diff audit được thực hiện bằng working-tree inspection thay vì staging.

Review: manual boundary review không phát hiện finding cần sửa; các lớp review độc lập không chạy được vì runtime hiện tại không cung cấp subagent.

## Spec Change Log


## Review Triage Log


## Design Notes

Chọn session opaque lưu server thay vì JWT để revoke/logout và đổi mật khẩu rõ ràng trong hệ thống một người dùng; client chỉ giữ cookie không đọc được bằng JavaScript. Password hashing nên dùng `crypto.scrypt` của Node nếu chưa cần thêm dependency, với salt riêng cho từng credential và tham số đủ mạnh theo runtime hiện tại.

## Verification

**Commands:**
- `npm run lint` -- không có lỗi lint.
- `npm run typecheck` -- không có lỗi TypeScript.
- `npm test` -- auth tests và inventory regression chạy trên database test riêng, không reset development/production.
- `npm run build` -- Next build thành công.
