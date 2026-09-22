---
title: 'Sửa popup phiếu khám và tự co giãn nội dung khám'
type: 'bugfix'
created: '2026-09-22'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-4-kiem-tra-ton-va-de-xuat-fefo-trong-toa-thuoc.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Popup tạo/chỉnh sửa phiếu khám dài làm nút `Lưu phiếu khám nháp` bị đẩy khỏi vùng nhìn thấy. Các ô nội dung khám đang cao sẵn nhiều dòng, làm form nặng và không phù hợp với thao tác nhập nhanh.

**Approach:** Giữ popup trong chiều cao viewport với body cuộn độc lập và footer action sticky luôn nhìn thấy. Đổi các trường nội dung khám thành textarea mặc định một dòng, tự tăng chiều cao theo nội dung khi bác sĩ nhấn Enter hoặc nhập thêm dòng; giữ grid, token light/dark, required/error behavior và API hiện có.

**Always:** Không đổi contract/API/database; nút lưu và hủy có trạng thái disabled khi đang lưu, footer có focus-visible và tương phản đủ ở cả theme; textarea không làm lệch cột và không tạo horizontal overflow; dữ liệu multiline cũ khi mở chỉnh sửa phải được hiển thị đủ.

**Never:** Không thêm migration, không đổi nghiệp vụ Visit/Prescription/FEFO, không thay đổi validation hoặc cách tính tổng tiền, không sửa các popup module khác ngoài CSS/component dùng chung cần thiết.

</frozen-after-approval>

## Implementation Notes

- Cần sửa `src/app/visits/visits-workspace.tsx` và `src/app/globals.css`.
- Dùng auto-grow bằng `scrollHeight` sau input và sau khi mở form có dữ liệu cũ; body popup cuộn, footer action sticky.
- Kiểm tra responsive tại viewport desktop/mobile, theme sáng/tối, keyboard focus và regression route `/visits`.
- Đã sửa popup thành header cố định, body form cuộn độc lập và footer `Lưu/Hủy` sticky; textarea nội dung khám mặc định một dòng và tự tăng chiều cao tối đa 240px.
- Không đổi API, schema, validation, Visit/Prescription/FEFO; chỉ thay đổi presentation và interaction ở màn hình Phiếu khám.

## Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass.
- `npm test` — pass: 20 test files, 136 tests.
- `npm run build` — pass.
- Browser smoke: `/login` → đăng nhập → `/visits` → mở `Lượt khám mới`; footer Lưu/Hủy visible trong viewport, textarea ba dòng không còn scrollbar dư sau khi reload, theme tối giữ tương phản cho popup. Breakpoint mobile 375px đã được kiểm tra ở màn hình `/visits`; chưa chạy lại toàn bộ create-popup flow ở viewport mobile.

## Review Triage Log

- Browser review — popup dài có thể đẩy nút lưu khỏi viewport: **đã xử lý** bằng body scroll độc lập và footer sticky; snapshot/screenshot mobile và desktop đều thấy nút Lưu/Hủy.
- Browser review — textarea ba dòng còn scrollbar do sai số border: **đã xử lý** bằng cộng 2px khi tính `scrollHeight`; kiểm tra thực tế cho `scrollHeight = clientHeight = 65`.
- UI review — nội dung khám cao sẵn nhiều dòng làm form nặng: **đã xử lý**; mỗi textarea bắt đầu một dòng, tự giãn theo Enter/nội dung và giữ giới hạn cuộn hợp lý.
- UI review — theme tối/mobile cần giữ parity: **đã xử lý/xác minh một phần**; popup dark dùng token `var(--surface)`/`var(--ink)` và đã kiểm tra trực tiếp; mobile breakpoint giữ một cột, nhưng chưa có browser automation riêng cho popup ở 375px.
- Blind Hunter — patient picker có thể bị clip khi vùng scroll của form mở sát mép dưới: **defer có chủ đích**; picker hiện là field đầu tiên của form, dropdown giới hạn 260px và không tái hiện trong smoke. Nếu bổ sung picker ở cuối form, cần chuyển dropdown sang portal/fixed layer.
- Blind Hunter — nút Hủy vẫn enabled khi đang lưu: **đã xử lý**; thêm `disabled={saving}`, đồng thời `closeCreate` và Escape đã chặn khi đang saving.
- Blind Hunter — lưới nội dung bị thành một cột ở desktop: **đã xử lý**; khôi phục 2 cột desktop, chuyển 1 cột tại breakpoint 767px.
- Blind Hunter — textarea chưa tính lại khi resize/đổi chiều rộng: **đã xử lý**; resize theo input, mở form, `window.resize` và `ResizeObserver` trên grid.
- Blind Hunter — secondary button hardcode nền trắng: **đã xử lý**; chuyển sang `var(--surface)` và giữ dark override hiện có.
- Blind Hunter — footer detail có thể bị đẩy khỏi viewport: **đã xử lý**; footer của popup chi tiết cũng sticky theo cùng token/layout.
- Blind Hunter — chưa có UI/Playwright regression test tự động: **defer**; repository hiện chưa có harness UI test ổn định, đã chạy manual browser smoke cùng typecheck/lint/build và regression suite; cần bổ sung khi QA automation story được mở.
