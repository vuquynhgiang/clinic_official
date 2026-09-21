---
title: 'Story 3.2 - Tìm bệnh nhân inline trong popup lượt khám'
type: 'feature'
created: '2026-09-21'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-2-tao-workspace-luot-kham-va-toa-thuoc.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Popup tạo/chỉnh sửa lượt khám hiện tách ô tìm kiếm bệnh nhân thành một khu vực riêng bên dưới trường Bệnh nhân, khác pattern form compact của Epic 2 và làm người dùng phải thao tác qua hai khu vực.

**Approach:** Đưa ô tìm kiếm trực tiếp vào trường Bệnh nhân. Khi nhập từ khóa, hiển thị danh sách dropdown ngay dưới trường với mã hồ sơ, họ tên và số điện thoại; chọn một kết quả sẽ điền vào trường và giữ nguyên contract tạo/chỉnh sửa Visit hiện tại.

**Always:** Debounce tìm kiếm, chống response cũ ghi đè kết quả mới, hiển thị loading/empty/error state, hỗ trợ keyboard/focus, label thật, required mark đỏ cùng dòng, theme sáng/tối và token UI hiện có. Chỉ chọn bệnh nhân active qua API hiện tại.

**Never:** Không đổi schema/migration, không đổi API patient search, không thêm nội dung khám/toa/ảnh/FEFO, không tạo Visit khi chỉ chọn kết quả, không làm thay đổi contract backend hoặc list Visit.

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| SEARCH | Popup mở, nhập tên/mã/số điện thoại | Dropdown hiện tối đa các kết quả phù hợp ngay dưới trường Bệnh nhân | Hiện loading rồi empty state nếu không có kết quả |
| SELECT | Chọn một kết quả | Trường Bệnh nhân hiển thị mã + tên; submit dùng đúng `patientId` | Không cho submit nếu chưa chọn |
| EDIT | Mở Visit DRAFT để chỉnh sửa | Trường đã hiển thị bệnh nhân hiện tại; có thể tìm và chọn bệnh nhân khác | Visit không DRAFT không mở form chỉnh sửa |
| ERROR | API tìm kiếm lỗi hoặc session hết hạn | Dropdown báo lỗi inline, không mất dữ liệu đã chọn | Hiển thị thông báo phiên/lỗi phù hợp |

</frozen-after-approval>

## Code Map

- `src/app/visits/visits-workspace.tsx` -- chuyển state/search result picker từ khu vực riêng vào control Bệnh nhân; giữ debounce, request sequence guard, submit và edit flow.
- `src/app/globals.css` -- thêm layout dropdown dưới field, z-index, keyboard/focus state và parity light/dark; tái sử dụng token và style option hiện có.
- `src/app/api/clinical/patients/route.ts` -- giữ nguyên endpoint search và response contract; không sửa nếu không cần.
- `tests/clinical/visit.integration.test.ts` -- giữ regression API tạo/chỉnh sửa; không cần migration vì thay đổi chỉ ở client.

## Tasks & Acceptance

**Execution:**

- [x] `src/app/visits/visits-workspace.tsx` -- đặt patient search input trong field Bệnh nhân và render dropdown kết quả -- giữ đúng `selectedPatient.id` khi submit.
- [x] `src/app/globals.css` -- style dropdown compact, responsive, theme parity và focus/selected state -- không làm lệch grid ngày khám.
- [x] `tests/clinical/visit.integration.test.ts` -- chạy regression API và error contract -- bảo đảm không thay đổi behavior backend.

**Acceptance Criteria:**

- Given popup tạo/chỉnh sửa đang mở, when bác sĩ nhập tên, mã hồ sơ hoặc số điện thoại, then kết quả xuất hiện dạng dropdown ngay dưới trường Bệnh nhân.
- Given bác sĩ chọn một kết quả, when form được submit, then request dùng đúng `patientId` của kết quả đã chọn.
- Given không có kết quả hoặc API lỗi, when tìm kiếm, then dropdown hiển thị empty/error state và không phá layout popup.
- Given theme sáng hoặc tối và viewport mobile, when mở dropdown, then field, danh sách và focus state vẫn đọc được, thẳng hàng và không tràn popup.

## Implementation Notes

- Đã chuyển search vào chính field Bệnh nhân; query chưa được chọn sẽ không thể submit và patient đang chọn được giữ lại nếu request tìm kiếm lỗi.
- Dropdown có debounce, request sequence guard, loading/empty/error state, đóng khi rời vùng picker, focus ring và keyboard Arrow/Home/End/Escape.
- Không thay đổi API, schema hoặc migration; test UI tự động được deferred vì repository chưa có browser/component test harness.

## Review Triage Log

- Blind Hunter — lỗi API search không hiển thị riêng trong dropdown: **đã xử lý** bằng `patientSearchError` và state alert trong dropdown.
- Blind Hunter — đang edit có thể mất patient đã chọn khi search lỗi: **đã xử lý**; giữ `selectedPatient`, chỉ khóa submit khi còn query chưa chọn kết quả.
- Blind Hunter — kết quả cũ còn hiển thị trong debounce: **đã xử lý**; xóa `patientOptions` ngay khi query đổi.
- Blind Hunter — dropdown không đóng khi rời field: **đã xử lý** bằng blur và kiểm tra focus trong vùng picker.
- Blind Hunter — keyboard navigation chưa đủ: **đã xử lý** với ArrowUp/ArrowDown/Home/End/Escape và focus return về input.
- Blind Hunter — cấu trúc combobox lồng button trong label: **đã xử lý**; tách label khỏi wrapper interactive và khai báo combobox/listbox semantics.
- Blind Hunter — dropdown có thể bị modal cắt: **đã xử lý**; visit modal cho phép dropdown overflow và dropdown tự scroll theo chiều cao tối đa.
- Blind Hunter — thiếu UI/E2E test: **deferred**; integration suite không kiểm tra rendered interaction và repository chưa có UI test harness, đã ghi vào `deferred-work.md`.
- Blind Hunter — spec chưa hoàn tất: **đã xử lý**; cập nhật task, implementation notes, verification và trạng thái `done`.

## Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass.
- `npm test` — pass: 18 test files, 126 tests.
- `npm run build` — pass: production build thành công.
- `git diff --check` — pass.
