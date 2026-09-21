---
title: 'Chuẩn hóa popup thêm mới, chỉnh sửa và chi tiết lượt khám'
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

**Problem:** Màn hình Phiếu khám hiện mở workspace chi tiết inline, chưa đồng nhất với các module phiếu của Epic 2; flow thêm mới, chỉnh sửa và xem chi tiết cần cùng pattern popup.

**Approach:** Chuẩn hóa Phiếu khám theo pattern Epic 2: `Thêm mới` mở popup nhập liệu, chỉnh sửa lượt khám `DRAFT` mở lại popup cùng form, click dòng hoặc action xem mở popup chi tiết. Chỉ cho sửa patient/ngày khám ở story này; nội dung khám và toa tiếp tục thuộc Story 3.3.

**Always:** Popup dùng `medicine-modal`, token light/dark, grid thẳng cột, required mark đỏ cùng dòng, error inline, focus keyboard và action icon có tooltip/aria-label. API update chỉ cho Visit `DRAFT`, transaction + audit không chứa PHI; detail là read-only.

**Never:** Không mở lại hoặc sửa Visit đã chốt/hủy; không thêm nội dung khám, dòng toa, version hoặc ledger trong thay đổi này; không tạo migration mới.

</frozen-after-approval>

## Implementation Notes

- Đã bổ sung `PUT /api/clinical/visits/[id]` và transaction update chỉ cho Visit `DRAFT`; audit lưu ID/trạng thái, không lưu PHI.
- UI Phiếu khám dùng cùng `medicine-modal` và pattern action icon của Epic 2: popup tạo mới/chỉnh sửa, popup chi tiết read-only, patient/date grid, trạng thái và action theo draft.
- Không tạo migration; thay đổi chỉ mở rộng API/service/repository và client interaction.

## Verification

- `npm run typecheck` — pass.
- `npm run lint` — pass.
- `npm test` — pass: 18 test files, 126 tests.
- `npm run build` — pass: production build và route `/api/clinical/visits/[id]` compile thành công.
- Integration coverage gồm tạo → chỉnh sửa Draft → xem chi tiết, chặn chỉnh sửa Visit đã Confirmed, validation ngày không hợp lệ và unauthorized response.

## Review Triage Log

- Blind Hunter — status race khi cập nhật: **đã xử lý** bằng `updateMany` kèm điều kiện `status: DRAFT`, nên lần ghi cạnh tranh không thể ghi đè Visit đã chuyển trạng thái.
- Blind Hunter — popup chi tiết và popup form có thể chồng nhau: **đã xử lý**; các hàm mở popup đóng state popup còn lại trước khi mở.
- Blind Hunter — focus keyboard/focus return cho popup chi tiết: **đã xử lý** bằng close ref, trigger ref và xử lý Escape.
- Blind Hunter — lỗi update hiển thị như lỗi create: **đã xử lý**; thông báo lỗi phân biệt tạo mới và chỉnh sửa.
- Blind Hunter — audit thiếu danh sách field thay đổi: **đã xử lý**; audit ghi `fields: [patientId, visitDate]` cùng ID/trạng thái, không ghi PHI.
- Blind Hunter — test chưa bao phủ error path: **đã xử lý**; bổ sung test 409, 400 và 401 trong integration suite.
- Blind Hunter — idempotency riêng cho PUT update: **deferred**; transaction và audit đã atomic, nhưng frozen intent chưa yêu cầu operation key/schema cho retry update và việc bổ sung sẽ mở rộng contract ngoài scope popup này.
- Blind Hunter — spec chưa hoàn tất trạng thái/verification: **đã xử lý**; spec chuyển `done` và ghi nhận bằng chứng kiểm tra ở mục Verification.

## Deferred Work

- **Bổ sung idempotency cho cập nhật lượt khám nháp khi client retry sau mất response.**
  - Nguồn: nhận định Blind Hunter trong review của spec này.
  - Lý do trì hoãn: cần quyết định operation key, thời hạn lưu kết quả và contract retry; không cần thiết để chuẩn hóa popup và có thể làm thay đổi schema/API.
