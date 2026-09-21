---
title: 'Story 3.2 - Tạo workspace lượt khám và toa thuốc thuộc lượt khám'
type: 'feature'
created: '2026-09-21'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'bcb5d46'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-1-tim-va-tao-ho-so-benh-nhan.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Màn hình Phiếu khám hiện còn là placeholder, nên bác sĩ chưa thể mở một lượt khám riêng cho từng bệnh nhân và tiếp tục làm việc mà không trộn dữ liệu giữa các lần khám.

**Approach:** Tạo aggregate lượt khám nháp thuộc một hồ sơ bệnh nhân và tự tạo prescription nháp 1-1 trong cùng transaction. Workspace hiển thị đúng bệnh nhân/lượt khám đang mở cùng các khu vực Khám/siêu âm, Toa thuốc, Tổng tiền và Phiếu in; các khu vực chưa thuộc story này có empty state rõ ràng để nối tiếp ở story sau.

## Boundaries & Constraints

**Always:** Route và API kiểm tra session; lượt khám dùng ngày hiện tại theo `Asia/Ho_Chi_Minh`; chỉ `DRAFT` được tiếp tục chỉnh sửa; prescription luôn có `visitId`, không liên kết trực tiếp chỉ bằng `patientId`; tạo lượt khám và prescription phải atomic, idempotent và ghi audit không chứa PHI; UI dùng token sáng/tối, layout compact, label thật, dấu `*` đỏ cùng dòng, grid thẳng cột, popup chọn bệnh nhân, loading/empty/error state và focus keyboard; bảng danh sách hỗ trợ pagination, kéo thả cột và resize theo convention chung.

**Never:** Không nhập nội dung khám, siêu âm, dòng thuốc, FEFO, chốt phiên bản, doanh thu, ledger hoặc in/PDF trong story này; không tạo side effect tồn kho/doanh thu; không hard-delete bệnh nhân/lượt khám; không tự lấy giá thuốc hiện tại để tính tổng; không ghi AppSheet/Google Sheets production.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| CREATE_DRAFT | Patient đang active, ngày khám mặc định hôm nay hoặc ngày hợp lệ | Tạo Visit `DRAFT` và Prescription `DRAFT` thuộc Visit trong một transaction | 401 nếu mất session; 404 nếu patient không tồn tại; retry cùng idempotency key trả kết quả cũ |
| OPEN_WORKSPACE | Visit tồn tại thuộc patient | Hiển thị đúng identity patient, ngày, trạng thái và 4 khu vực nghiệp vụ | 404 nếu không tồn tại; không trả dữ liệu nhạy cảm không cần thiết |
| LIST_HISTORY | Patient có nhiều Visit | Danh sách/ lịch sử tách từng lượt, mỗi lượt có prescription và tổng nháp riêng | Phân trang ổn định, empty state khi chưa có lượt |
| CONFLICT | Cùng idempotency key nhưng payload khác | Không tạo Visit/Prescription thứ hai | Trả lỗi `CONFLICT`, không ghi một phần |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và migration mới -- thêm `Visit`, `Prescription`, status enum và quan hệ Patient → Visit → Prescription; không sửa bảng inventory.
- `src/server/clinical/domain/visit-command.ts` -- validate patient/date/idempotency và trạng thái draft.
- `src/server/clinical/application/visit-service.ts` -- list/create/get workspace, điều phối repository và invariant liên kết prescription.
- `src/server/clinical/adapters/prisma-visit-repository.ts` -- transaction tạo Visit + Prescription, query lịch sử, audit và idempotency.
- `src/app/api/clinical/visits/route.ts` và `[id]/route.ts` -- API có session guard, error contract ổn định.
- `src/app/visits/page.tsx` và `src/app/visits/visits-workspace.tsx` -- thay placeholder bằng danh sách, popup chọn bệnh nhân và workspace compact.
- `src/app/patients/patients-workspace.tsx` -- tái sử dụng contract tìm bệnh nhân và bổ sung action mở flow tạo lượt khám nếu phù hợp.
- `src/app/globals.css` -- token/layout/modal/workspace responsive, theme parity và các quy tắc table UI dùng chung.
- `tests/clinical/visit.integration.test.ts` và `tests/inventory/test-database.ts` -- migration, atomic create, idempotency, history isolation, auth và regression reset.

## Tasks & Acceptance

**Execution:**

- [x] `prisma/schema.prisma` và `prisma/migrations/` -- tạo schema Visit/Prescription nháp và migration additive -- bảo đảm liên kết đúng aggregate.
- [x] `src/server/clinical/domain/visit-command.ts`, `application/visit-service.ts`, `adapters/prisma-visit-repository.ts` -- implement validate/list/create/get với transaction, clinic clock, idempotency và audit -- không ghi inventory/revenue.
- [x] `src/app/api/clinical/visits/` -- expose GET/POST/detail có session guard -- giữ error contract `{ error: { code, message } }`.
- [x] `src/app/visits/` và `src/app/globals.css` -- xây workspace, popup chọn patient, history và 4 section empty/summary theo UI lesson -- giữ theme, alignment và responsive parity.
- [x] `tests/clinical/visit.integration.test.ts` và regression flow -- kiểm thử các scenario trên PostgreSQL thật -- ngăn conflict với Epic 1–2 và Story 3.1.

**Acceptance Criteria:**

- Given một bệnh nhân active, when bác sĩ chọn `Lượt khám mới` và xác nhận, then hệ thống tạo Visit `DRAFT` cùng Prescription `DRAFT` thuộc đúng Visit.
- Given lượt khám đang nháp, when workspace được mở, then hiển thị đúng bệnh nhân, ngày khám, trạng thái và các section Khám/siêu âm, Toa thuốc, Tổng tiền, Phiếu in.
- Given bệnh nhân có nhiều lượt khám, when bác sĩ mở lịch sử, then mỗi dòng giữ đúng Visit, prescription và tổng tiền nháp, không trộn dữ liệu giữa các lượt.
- Given request tạo bị retry, when cùng idempotency key/payload được gửi lại, then trả kết quả cũ và không tạo bản ghi trùng.
- Given user chưa đăng nhập hoặc patient không tồn tại, when gọi API, then request bị từ chối rõ ràng và database không ghi một phần.

## Implementation Notes

- Migration additive `20260921000022_clinical_visits_prescriptions` đã được áp dụng bằng `npm run db:deploy` cho database development/test. `prisma migrate dev` bị chặn bởi lỗi shadow database có sẵn trong migration `20260920000001_medicine_specifications`, nên không sửa lịch sử migration cũ trong story này.
- API tạo lượt khám dùng transaction, idempotency key và audit chỉ chứa ID/trạng thái; không ghi inventory/revenue hoặc PHI vào audit.
- UI giữ convention compact của hệ thống: popup tạo mới, required mark đỏ cùng dòng, grid thẳng cột, bảng pagination/drag-resize và bảo toàn preference sau hydration.

## Verification

**Commands:**

- `npm run typecheck` -- expected: không có lỗi TypeScript.
- `npm run lint` -- expected: không có lỗi ESLint.
- `npm test` -- expected: toàn bộ integration suite PostgreSQL pass.
- `npm run build` -- expected: route `/visits` và API clinical build thành công.

**Evidence:**

- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- pass: 18 test files, 125 tests.
- `npm run build` -- pass: route `/visits`, `/api/clinical/visits` và `/api/clinical/visits/[id]` được build.
- Browser smoke -- pass: login → mở `/visits` → tạo lượt khám nháp → mở workspace 4 section → kiểm tra route `/inventory` không regression; console sau fix không còn React key warning.

## Review Triage Log

| Finding | Verdict | Evidence / disposition |
|---|---|---|
| Lịch sử lượt khám lọc mất bệnh nhân đã inactive | `medium / patch` | Đã bỏ điều kiện `active` khỏi query history; creation vẫn yêu cầu patient active. |
| Pagination thiếu tie-breaker khi cùng ngày/giờ | `low / patch` | Đã thêm `id desc` sau `visitDate` và `createdAt`. |
| Concurrent request cùng idempotency key có thể trả 500 | `medium / patch` | Đã bắt unique race, reload request đã commit và replay đúng payload; thêm test đồng thời. |
| Client tạo key mới mỗi lần submit | `medium / patch` | Đã giữ key trong modal attempt và chỉ tạo lại khi mở flow mới. |
| Idempotency key global, không gắn actor/operation | `false` | Sản phẩm hiện có 1 doctor; key UUID do client tạo và không có đường dẫn user khác tái sử dụng gây sai dữ liệu trong scope story. |
| `Visit.createdBy` chưa có FK DoctorAccount | `false` | Không có caller cho phép actor tùy ý; session guard cung cấp doctor ID và các audit actor hiện hữu cũng dùng cùng convention không FK trực tiếp. |
| Form có thể submit ngày rỗng | `low / patch` | Đã kiểm tra `visitDate` ở client trước POST; API vẫn giữ default ngày clinic khi field bị bỏ qua theo contract. |
| Search bệnh nhân trả response cũ ghi đè query mới | `medium / patch` | Đã thêm request sequence guard cho search và list, đồng thời bỏ cập nhật từ request stale. |
| localStorage write có thể throw | `low / patch` | Đã bọc cả read/write trong fallback, lỗi storage không làm hỏng page. |
| Persisted column order có duplicate | `low / patch` | Đã validate bằng `Set` trước khi apply preference. |
| Session hết hạn hiện generic error | `low / patch` | Đã hiển thị trạng thái phiên hết hạn rõ ràng cho list và patient picker. |
| Dialog thiếu keyboard close/focus return | `low / patch` | Đã hỗ trợ Escape và trả focus về button mở modal; focus search vẫn dùng `autoFocus`. Focus trap đầy đủ được giữ ngoài scope hiện tại. |
| Visit modal phá dark theme | `false` | Selector `[data-theme="dark"] ... .medicine-modal` đã bao phủ `visit-modal`; không tái hiện lỗi trong smoke. |
| Workspace luôn hiển thị là Nháp | `low / patch` | Đã derive eyebrow và badge từ status thực tế của Visit. |
| Thiếu automated UI test cho tạo/chọn workspace | `defer` | Repository chưa có browser/component test harness; đã kiểm bằng browser smoke và giữ item cho QA automation trước khi mở rộng UI test stack. |
| List API test chỉ assert status 200 | `low / patch` | Đã assert body, item, total, pagination và ngày `YYYY-MM-DD`. |
| Chưa có fault-injection test chứng minh rollback khi lỗi late transaction | `defer` | Transaction boundary và atomic success/missing-patient đã được kiểm; thêm fault-injection harness là hạng mục test infrastructure riêng. |
| Fallback clinic date malformed | `false` | API truyền `clinicTodayIso()` đã validate ở domain; không có caller production nào đưa default date tùy ý. |
| Invalid changed payload phải ưu tiên CONFLICT | `false` | Parse/validation trước idempotency lookup là contract hợp lý; payload invalid không được coi là request replay hợp lệ. |
| Detail trả phone/birth dù workspace chưa dùng | `false` | Đây là dữ liệu của doctor đã đăng nhập, được dùng trong list/patient picker và không có yêu cầu privacy mới trong frozen intent. |
| Edge reviewer tham chiếu guard/ref không tồn tại | `false` | Các snippet như `requestId`, `keyRef`, `renderStatusSpecificWorkspace` không có trong diff; triage dựa trên code thực tế, không theo snippet suy đoán. |

**Manual checks:**

- Login → Phiếu khám → Lượt khám mới → tìm/chọn bệnh nhân → tạo draft → mở lại history → kiểm tra theme sáng/tối, keyboard focus, popup và các cột thẳng hàng; sau đó kiểm tra login/logout và route inventory cũ.
