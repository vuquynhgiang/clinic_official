---
title: 'Đồng bộ theme Dashboard và shell'
type: 'refactor'
created: '2026-09-26'
status: 'in-progress'
route: 'oneshot'
review_loop_iteration: 0
baseline_commit: 'bece986'
context:
  - 'AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Dark mode trên Dashboard làm nền card tối nhưng chữ Ant Design vẫn tối, trong khi shell còn nhiều màu hardcode khiến hai theme không đồng nhất. Nút chuyển theme cũng chưa đủ rõ về trạng thái.

**Approach:** Đồng bộ ConfigProvider với theme algorithm sáng/tối, thay các màu shell/Dashboard bằng token hoặc biến CSS theo theme, và bổ sung nhãn/tooltip rõ ràng cho nút chuyển theme. Không thay đổi dữ liệu nghiệp vụ hay layout ngoài phạm vi cần thiết.

</frozen-after-approval>

## Code Map

- `src/app/layout.tsx` -- ConfigProvider theme tokens; cần dùng algorithm theo theme hiện tại.
- `src/app/components/clinic-shell.tsx` -- lưu theme, toggle và inline shell styles.
- `src/app/dashboard-content.tsx` -- Ant Design cards/panels hiển thị dữ liệu Dashboard.
- `src/app/globals.css` -- token và dark selectors cho shell/Dashboard.

## Tasks & Acceptance

**Execution:**
- [x] `src/app/layout.tsx`, `src/app/components/clinic-shell.tsx`, `src/app/globals.css`, `src/app/dashboard-content.tsx` -- đồng bộ theme tokens, màu shell và affordance chuyển theme.

**Acceptance Criteria:**
- Given Dashboard ở dark mode, when mở trang, then card, panel, heading và body text đều đạt tương phản đọc được.
- Given Dashboard ở light mode, when chuyển theme, then không còn màu dark bị rò sang light và shell giữ đúng màu token.
- Given người dùng nhìn nút theme, when chưa thao tác, then tooltip/label cho biết rõ hành động chuyển sang theme còn lại.

## Implementation Notes

## Verification

**Commands:**
- `npm run typecheck` -- expected: success.
- `npx eslint src/app/layout.tsx src/app/components/clinic-shell.tsx src/app/dashboard-content.tsx` -- expected: success.
- `npm run build` -- expected: success.
