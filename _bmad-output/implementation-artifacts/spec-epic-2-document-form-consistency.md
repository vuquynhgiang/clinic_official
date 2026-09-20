---
title: 'Chuẩn hóa mã phiếu và form Detail cho nghiệp vụ kho'
type: 'bugfix'
created: '2026-09-21'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
baseline_commit: 'ba2fbf9e89c88a58c73e766b43def778bf3090d2'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-epic-2-persisted-warehouse-documents.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Ba màn hình Kiểm kê, Chuyển kho và Xuất kho chưa hiển thị mã phiếu trong popup; danh sách sau khi tải API có thể mất field ngày dẫn tới `Invalid Date`; thao tác sửa chưa đồng nhất với Nhập kho; và Detail đang dùng select dài, không phù hợp với bảng tồn theo vị trí.

**Approach:** Chuẩn hóa document UI dùng chung: hiển thị mã phiếu tự sinh theo subtype (`KK`, `CK`, `XK`) và ngày, normalize response API trước khi render, dùng SVG icon actions như Nhập kho, và thay select Detail bằng popup bảng tồn theo vị trí có checkbox, tìm kiếm, chọn nhiều và OK fill vào detail để nhập số lượng tương ứng.

**Always:** Áp dụng đồng nhất cho COUNT, TRANSFER và DISPATCH; không thay đổi contract ledger/status; phiếu đã xác nhận vẫn khóa; giữ popup, table preferences, theme và accessibility hiện có.

**Never:** Không ghi trực tiếp tồn kho từ UI; không tạo mã phiếu phía client làm source of truth; không bỏ validation backend; không sửa nghiệp vụ nhập kho ngoài việc tham chiếu style.

</frozen-after-approval>

## Implementation Notes

- Backend list contract now returns `nextCode` and accepts an optional validated `date` query for the popup preview; code generation remains server-side.
- Shared document UI normalizes subtype fields after every API load, renders safe Vietnamese dates, shows read-only `Mã phiếu`, and uses receipt-style SVG actions for draft rows.
- Shared DetailPicker is used by Kiểm kê, Chuyển kho and Xuất kho. It supports search, checkbox multi-select, table reorder/resize preferences, and fills editable quantity fields in the document form.
- Regression gate: `npm run typecheck`, `npm run lint`, `npm run build`, and the browser smoke flow for all three routes must pass before closing this spec.

## Review Triage Log

- `false` — Blind hunter cho rằng UI cho phép chuyển cùng vị trí nguồn/đích; domain schema đã có `superRefine` từ chối hai UUID giống nhau trước khi ghi phiếu.
- `defer` — Blind hunter phát hiện picker Xuất kho chưa enforce FEFO; đây là rule domain/backend có sẵn trong bài học, cần tách thành slice FEFO riêng thay vì chỉ xử lý presentation popup.
- `defer` — Blind hunter phát hiện bảng Detail editor chưa có preference kéo thả/resize/keyboard; đây là component table dùng chung cần hợp nhất sau khi chốt harness, không làm thay đổi contract phiếu trong slice này.
- `patch` — Blind hunter và edge-case hunter phát hiện Escape đóng form cha khi picker đang mở; đã thêm guard đóng picker trước.
- `patch` — Blind hunter phát hiện preview mã phiếu có thể race khi đổi ngày nhanh; đã thêm request sequence guard.
- `patch` — Blind hunter phát hiện default code date dùng UTC; đã chuẩn hóa mặc định server theo ngày `Asia/Ho_Chi_Minh`.
- `patch` — Blind hunter và edge-case hunter phát hiện confirm picker có thể làm mất line nháp không còn trong `stockOptions`; đã preserve các line đó.
- `patch` — Blind hunter phát hiện edit phiếu Chuyển kho không khôi phục vị trí đích; đã khởi tạo `destinationId` từ line hiện hữu.
- `defer` — Blind hunter phát hiện resizer/reorder picker chưa có keyboard operation; repository chưa có table keyboard harness và đã ghi nhận cho component dùng chung.
- `patch` — Blind hunter phát hiện row tồn bằng 0 vẫn chọn được cho Xuất kho/Chuyển kho; picker hiện lọc các row không còn tồn ở hai route này.
- `defer` — Blind hunter phát hiện preview failure chưa có trạng thái lỗi riêng; đây là lỗi UX mạng ngoài happy path, cần gom với cơ chế async form state dùng chung.
- `patch` — Verification-gap reviewer yêu cầu kiểm chứng GET `date/nextCode`; đã thêm integration test cho cả COUNT/TRANSFER/DISPATCH và invalid date.
- `defer` — Verification-gap reviewer yêu cầu browser/component test cho popup; đã thực hiện browser smoke thủ công trên cả ba route, còn automated UI harness được ghi nhận riêng trong deferred work.
