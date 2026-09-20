---
title: 'Story 2.5 - Tối giản thẻ kho inline'
type: 'bugfix'
created: '2026-09-20'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-5-stock-views-enhancement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Vùng chi tiết lịch sử xuất nhập mở inline dưới dòng tồn theo sản phẩm đang có thêm tiêu đề, tên sản phẩm, tổng tồn và nút Đóng; các phần này dư thừa vì người dùng đã click trực tiếp trên dòng sản phẩm để mở hoặc đóng.

**Approach:** Giữ nguyên bảng lịch sử xuất nhập inline và toàn bộ hành vi hiện có, chỉ loại bỏ phần heading/tổng tồn/nút Đóng bên ngoài bảng. Click dòng lần hai, nút thẻ kho hoặc chuyển tab vẫn đóng chi tiết như hiện tại.

</frozen-after-approval>

## Implementation Notes

Thay đổi chỉ nằm ở render UI của thẻ kho inline; không thay đổi API, database, ledger, pagination hoặc table preferences. Đã thêm nhãn truy cập ẩn cho bảng và giữ tên thuốc trong trạng thái tải/rỗng/lỗi. Typecheck, lint, integration test và production build đều pass.

## Review Triage Log

- `false`: inline detail là một `tr` sibling của dòng sản phẩm, nên thao tác phân trang không bubble vào handler của dòng sản phẩm.
- `patch`: thêm `role="region"`, `aria-label` và caption ẩn cho bảng để bỏ heading hiển thị nhưng vẫn giữ ngữ cảnh truy cập.
- `patch`: trạng thái tải/rỗng/lỗi đã nêu tên thuốc, tránh mơ hồ khi mở bằng bàn phím hoặc đổi dòng nhanh.
- `patch`: bỏ CSS heading không còn dùng và reset khoảng cách trên bảng inline.
- `false`: không có component test harness cho markup này; bộ integration/API regression, typecheck, lint và build đã pass sau thay đổi.
