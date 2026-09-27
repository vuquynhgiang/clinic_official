---
title: 'Tinh chỉnh bố cục và trạng thái rỗng Dashboard'
type: 'refactor'
created: '2026-09-26'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - 'AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Dashboard desktop đang có khoảng trắng đầu trang lớn, panel công việc mất cân đối, empty state yếu, tiêu đề TH Clinic xuống dòng quá nhiều và ngày “hôm nay” bị hardcode.

**Approach:** Tinh chỉnh riêng layout Dashboard bằng Ant Design và class CSS scoped, cân bằng hai panel dưới, tăng rõ ràng cho empty state/CTA, đồng thời tính ngày nghiệp vụ tại server theo múi giờ phòng khám. Giữ nguyên dữ liệu placeholder, route, auth, cấu trúc responsive và không mở rộng sang kiến trúc theme toàn cục.

</frozen-after-approval>

## Implementation Notes

- `src/app/page.tsx`: tính và format ngày nghiệp vụ ở server bằng helper dùng chung, chỉ truyền chuỗi hiển thị sang client.
- `src/app/dashboard-content.tsx`: thêm class scoped, cân chiều cao hai panel, căn giữa empty state, giảm hierarchy tiêu đề panel và tăng vùng bấm CTA.
- `src/app/globals.css`: thêm duy nhất các rule `dashboard-*`, không đổi selector layout dùng chung.
- Xác minh: typecheck, ESLint mục tiêu, diff check và production build đạt; test clinic-date bị chặn trước khi chạy vì Vitest không tìm thấy package `vite` trong dependency state hiện tại.


## Review Triage Log

- false — spec one-shot theo workflow chỉ giữ Intent và Implementation Notes; acceptance criteria đầy đủ không áp dụng cho nhánh này.
- defer — chưa có UI regression harness để kiểm tra wiring ngày động, auth render và redirect ở cấp page; build chỉ chứng minh contract compile/render server.
- defer — chưa thể chụp lại desktop/mobile/light/dark trong phiên Codex hiện tại vì Antigravity Browser không bridge sang Codex; cần visual verification bằng screenshot mới.