---
title: 'Story 1.2 - App shell và điều hướng responsive'
type: 'feature'
created: '2026-09-19'
status: 'done'
route: 'dispatch'
baseline_commit: 'eac6c0e07828ca396c5cb873eeacb9e55185f3b3'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-1-context.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/MASTER.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/pages/dashboard.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Sau khi đăng nhập, ứng dụng mới chỉ có Dashboard placeholder không có khung điều hướng nhất quán; bác sĩ chưa thể chuyển giữa các khu vực nghiệp vụ hoặc mở deep link responsive.

**Approach:** Xây app shell dùng chung gồm sidebar desktop, top bar và menu mobile/tablet; bảo vệ shell bằng session guard, hiển thị route active rõ ràng, và tạo các route placeholder có thể thay thế dần bằng stories nghiệp vụ sau.

## Boundaries & Constraints

**Always:** Dashboard là route mặc định sau login; sidebar hiển thị Dashboard, Bệnh nhân, Phiếu khám, Thuốc & kho, Nhắc hẹn, Báo cáo; active state phải có text/aria hiện diện; deep link giữ đúng route; dưới 1024px dùng menu có thể mở/đóng bằng keyboard; focus visible, accessible label và reduced motion; private route không render nội dung khi chưa có session.

**Never:** Không xây nghiệp vụ bệnh nhân/kho/khám/báo cáo trong story này; không thêm icon library hoặc dependency lớn; không dùng emoji làm icon; không phá login/session đã có; không tạo layout yêu cầu dữ liệu giả có thể bị hiểu là số liệu thật.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|----------------------------|----------------|
| DESKTOP_NAV | Session hợp lệ, viewport >= 1024px | Sidebar đầy đủ, route active rõ, click chuyển URL đúng | N/A |
| MOBILE_NAV | Session hợp lệ, viewport < 1024px | Top bar có nút mở menu; menu đóng sau chọn route và trả focus | Nút có aria-label; Esc đóng menu |
| DEEP_LINK | Truy cập trực tiếp `/patients` hoặc route placeholder khi đã login | Shell giữ nguyên và section tương ứng hiển thị | Route không hợp lệ hiển thị not-found/placeholder an toàn |
| UNAUTHENTICATED | Không có hoặc session hết hạn | Không render nội dung clinic, redirect `/login` | Không submit mutation ngầm |

</frozen-after-approval>

## Code Map

- `src/app/page.tsx` -- Dashboard server page hiện kiểm tra `getCurrentDoctor`; giữ auth boundary và chuyển phần layout vào shell dùng chung.
- `src/app/layout.tsx` -- root layout; giữ import global CSS và lang `vi`.
- `src/app/globals.css` -- style hiện tại của login/dashboard; mở rộng token, shell, responsive breakpoints và focus states.
- `src/server/auth/application/session-guard.ts` -- tái sử dụng `getCurrentDoctor`, không tạo auth logic mới ở client.
- `design-system/th-clinic/MASTER.md` -- palette, typography, spacing, accessibility và anti-patterns.
- `design-system/th-clinic/pages/dashboard.md` -- dashboard max-width/grid/density override.
- `_bmad-output/planning-artifacts/ux-designs/ux-THClinic-2026-09-19/{DESIGN.md,EXPERIENCE.md}` -- contract sidebar/top bar, responsive breakpoints và route list.

## Tasks & Acceptance

**Execution:**
- [x] Tạo component client `ClinicShell` với sidebar/top bar/mobile menu, route active và logout; dùng SVG icon nhất quán và accessible labels.
- [x] Nâng Dashboard thành overview có cards rõ ràng, số liệu placeholder được ghi là chưa có dữ liệu, và không làm sai source of truth.
- [x] Tạo các route placeholder `/patients`, `/visits`, `/inventory`, `/reminders`, `/reports` qua một pattern dùng chung; tất cả route được auth guard.
- [x] Mở rộng global CSS theo design system và responsive 375/768/1024/1440; bảo đảm focus, reduced motion và không horizontal overflow.
- [x] Bổ sung test/build smoke phù hợp và kiểm tra thủ công các route desktop/mobile/logout.

**Acceptance Criteria:**
- Given bác sĩ đã đăng nhập, when mở app, then thấy sidebar desktop với đủ sáu mục và Dashboard active.
- Given viewport dưới 1024px, when mở menu, then top bar có trigger accessible, menu mở/đóng được bằng keyboard và chọn mục sẽ điều hướng.
- Given bác sĩ mở route nghiệp vụ trực tiếp, when session hợp lệ, then shell giữ nguyên và URL/active state đúng.
- Given người dùng chưa đăng nhập hoặc session hết hạn, when truy cập route clinic, then bị redirect `/login` và không thấy nội dung clinic.

## Implementation Notes

Đã thêm `ClinicShell` client cho sidebar/topbar/menu responsive, route active, logout và focus return khi đóng menu bằng Escape. Dashboard hiện dùng overview cards và ghi rõ các số liệu đang chờ module nghiệp vụ; năm route placeholder dùng `ClinicSectionPage` và giữ server-side session guard.

Verification: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` đều pass; regression suite 4 files/27 tests. Chrome DOM smoke test xác nhận Dashboard và navigation labels; UI không tạo dữ liệu nghiệp vụ giả.

## Spec Change Log


## Review Triage Log


## Design Notes

Shell là client component chỉ quản lý trạng thái menu và navigation; dữ liệu/guard vẫn ở server page/layout. Placeholder route dùng cùng component để không tạo mock data nghiệp vụ và giúp Epic 2/3 thay từng section mà không đổi IA.

## Verification

**Commands:**
- `npm run typecheck` -- không có lỗi TypeScript.
- `npm run lint` -- không có lỗi lint.
- `npm run build` -- build Next thành công.
- `npm test` -- regression suite hiện tại vẫn pass.

**Manual checks:**
- Đăng nhập, kiểm tra sidebar/active state, mở menu ở viewport mobile, deep link từng route và logout.
