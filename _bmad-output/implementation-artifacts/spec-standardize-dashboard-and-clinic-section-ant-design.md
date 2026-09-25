---
title: 'Chuẩn hóa Dashboard và trang khu vực bằng Ant Design'
type: 'refactor'
created: '2026-09-26'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context:
  - 'AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `DashboardPage` và `ClinicSectionPage` vẫn dựng các thành phần giao diện chính bằng HTML/CSS riêng, chưa đồng nhất với hệ thống Ant Design đã được cấu hình toàn ứng dụng.

**Approach:** Thay các primitive trình bày bằng Card, Grid, Typography, Tag, Empty/Result, Button và icon của Ant Design; giữ nguyên Server Component, xác thực, nội dung tiếng Việt, route, semantics truy cập và responsive hiện có. Không mở rộng sang dữ liệu Dashboard thật, logic ngày nghiệp vụ hay kiến trúc theme toàn cục.


**Quyết định:** Cho phép tách hai presentation component có `"use client"`; page tiếp tục giữ auth guard phía server.

</frozen-after-approval>

## Code Map

- `src/app/page.tsx` — giữ Server Component và auth guard; chỉ truyền dữ liệu hiển thị vào presentation component.
- `src/app/clinic-section-page.tsx` — giữ Server Component và auth guard; chỉ truyền section/copy vào presentation component.
- `src/app/dashboard-content.tsx` — presentation component mới dùng Ant Design cho Dashboard.
- `src/app/clinic-section-content.tsx` — presentation component mới dùng Ant Design cho placeholder khu vực.
## Implementation Notes


- Production build phát hiện Ant Design không thể import trực tiếp trong hai async Server Components; cần client boundary riêng. Dừng triển khai để xin quyết định về footprint.

## Review Triage Log

- fixed — Ant Row kết hợp class CSS grid làm sai độ rộng panel; bỏ class grid ở Row phía dưới và dùng hoàn toàn breakpoint Ant.
- defer — ngày Dashboard hardcode là hành vi có sẵn, cần một slice riêng dùng clinic clock/timezone backend.
- fixed — title của Result bị mất heading semantic; dùng h2 thật trong Result.
- fixed — Empty dùng class layout cũ không phù hợp wrapper ảnh Ant; bỏ class layout cũ và dùng Empty chuẩn.
- defer — ConfigProvider chưa đổi algorithm theo theme của shell; đây là vấn đề theme toàn cục có sẵn, không chỉ hai component.
- defer — selector .empty-workspace dark bị thiếu scope data-theme trong CSS có sẵn; cần sửa cùng audit theme toàn cục.
- defer — chưa có hạ tầng regression UI cho flow auth/dashboard/clinic; test hiện tại là domain/API và npm test đang bị thiếu package vite.