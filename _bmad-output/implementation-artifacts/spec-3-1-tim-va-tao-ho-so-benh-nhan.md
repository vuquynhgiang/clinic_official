---
title: 'Story 3.1 - Tìm và tạo hồ sơ bệnh nhân'
type: 'feature'
created: '2026-09-21'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '22567eb0856a3245fe86cce9216e7e01e0f74243'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/ux-designs/ux-THClinic-2026-09-19/DESIGN.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Màn hình Bệnh nhân hiện mới là placeholder. Bác sĩ cần tìm đúng hồ sơ trước khi khám và tạo hồ sơ mới khi chưa có, tránh tạo trùng và giữ dữ liệu hành chính dùng lại cho các lượt khám sau.

**Approach:** Bổ sung bounded context `clinical` với model `Patient`, repository/service, API có session guard và workspace Bệnh nhân. Màn hình có tìm kiếm theo mã hồ sơ, tên hoặc số điện thoại; kết quả hiển thị thông tin nhận diện đủ dùng; nút `Thêm mới` mở popup form; backend tự sinh mã hồ sơ. Khi phát hiện ứng viên trùng, API trả danh sách ứng viên để UI cảnh báo và yêu cầu xác nhận rõ ràng trước khi tạo tiếp.

## Boundaries & Constraints

**Always:** Mã hồ sơ do backend cấp, read-only trên UI và unique; lưu số điện thoại gốc đồng thời có giá trị chuẩn hóa để tìm kiếm; chỉ một trong `birthDate` hoặc `birthYear` được có giá trị; giới tính là lựa chọn kiểm soát (`Nam`, `Nữ`, `Khác`, `Chưa xác định`); create/update đi qua session guard và ghi audit không chứa PHI đầy đủ; search có phân trang, trạng thái rỗng và loading; bảng tuân thủ drag-drop cột, resize và preference; theme sáng/tối dùng design token; dữ liệu nhập được giữ lại khi validation lỗi.

**Never:** Không tự merge hai hồ sơ; không hard-delete bệnh nhân; không ghi AppSheet/Google Sheets production; không thêm Visit, khám, toa, ảnh hoặc PDF trong story này; không lưu bản sao tên/điện thoại bệnh nhân vào bảng inventory; không log họ tên, số điện thoại, địa chỉ hoặc ghi chú đầy đủ.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| SEARCH | Query mã/tên/số điện thoại, page/pageSize hợp lệ | Trả danh sách identity fields và tổng số bản ghi | Query rỗng trả danh sách gần nhất hoặc empty state; quá dài bị validation |
| CREATE_VALID | Tên, giới tính, ngày sinh hoặc năm sinh hợp lệ | Tạo Patient active với mã backend cấp và audit actor | 401 nếu mất session; 400 nếu field không hợp lệ |
| DUPLICATE_CANDIDATES | Tên + phone trùng/ gần trùng hồ sơ hiện có | Trả 409 kèm candidates; UI hiển thị cảnh báo và lựa chọn mở hồ sơ | Không tạo dữ liệu khi chưa confirm |
| CREATE_CONFIRMED | Người dùng xác nhận tạo mới dù có candidates | Tạo hồ sơ mới, giữ liên kết audit và trả record | Không tự merge; conflict nếu request idempotency khác payload |
| EDIT | Hồ sơ tồn tại, dữ liệu mới hợp lệ | Cập nhật thông tin hành chính, mã không đổi | 404 nếu không tồn tại; 409 nếu identity conflict |
| PHONE_SEARCH | Raw phone có khoảng trắng/`+84`/`0` | Match theo `phoneNormalized`, vẫn hiển thị raw phone đã nhập | Không suy đoán số sai định dạng |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và migration mới -- thêm `Patient` additive, index mã/tên/phoneNormalized, không sửa bảng production inventory.
- `src/server/clinical/domain/patient-command.ts` -- normalize/validate command, birthDate XOR birthYear, duplicate policy.
- `src/server/clinical/application/patient-service.ts` -- search/create/update, duplicate conflict, audit port và idempotency boundary.
- `src/server/clinical/adapters/prisma-patient-repository.ts` -- query phân trang, phone normalization và transaction persistence.
- `src/app/api/clinical/patients/route.ts` và `[id]/route.ts` -- GET/POST/PATCH với error contract `{ error: { code, message } }`.
- `src/app/patients/` -- workspace table, search, pagination, create/edit popup và duplicate warning.
- `src/app/clinic-section-page.tsx` -- thay placeholder route patients bằng workspace mới, giữ regression routes.
- `tests/clinical/` và `tests/inventory/test-database.ts` -- integration patient API, duplicate, validation, audit và reset isolation.

## Tasks & Acceptance

**Execution:**

- [x] Tạo model/migration và repository/service cho Patient.
- [x] Xây API search/create/update với session guard, duplicate conflict và audit.
- [x] Xây màn hình Bệnh nhân theo compact UI, popup form, table preferences, pagination và theme parity.
- [x] Bổ sung integration tests và regression flow đăng nhập → Dashboard → route clinic → logout → login lại.
- [x] Cập nhật sprint status và ghi verification evidence.

**Acceptance Criteria:**

- Given bác sĩ nhập tên, phone hoặc mã hồ sơ, when tìm kiếm, then kết quả hiển thị tên, mã, phone, giới tính và ngày/năm sinh đủ để chọn đúng hồ sơ.
- Given chưa có hồ sơ phù hợp, when tạo mới với dữ liệu hợp lệ, then mã hồ sơ được backend cấp và hồ sơ xuất hiện trong danh sách.
- Given có hồ sơ có dấu hiệu trùng, when submit, then UI cảnh báo trước khi lưu và không tạo cho đến khi người dùng xác nhận rõ ràng.
- Given nhập ngày sinh và năm sinh đồng thời hoặc field không hợp lệ, when submit, then lỗi inline, không mất dữ liệu form và không ghi DB.
- Given người dùng sửa hồ sơ, when lưu thành công, then mã không đổi, thông tin mới hiển thị sau reload và audit có actor/action nhưng không chứa PHI đầy đủ.

## Assumptions to Confirm at Checkpoint

- Mã hồ sơ đề xuất `BNYYMMDD-001`, sinh tuần tự theo ngày nghiệp vụ giống convention mã phiếu kho.
- Duplicate là cảnh báo có xác nhận; không block tuyệt đối vì một số bệnh nhân có thể dùng chung số điện thoại.
- Birth date và birth year dùng hai field thay thế nhau; UI tự khóa field còn lại sau khi người dùng chọn một loại.

## Verification Plan

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- Integration test PostgreSQL thật cho migration, search, create/update, 409 duplicate, raw/normalized phone, audit và reset isolation.
- Smoke test UI: login → Bệnh nhân → search → thêm mới → duplicate warning → edit → reload → logout/login; kiểm tra cả light/dark theme.

## Verification Evidence

- `npm run typecheck` — pass.
- `npm run lint` — pass.
- `npm test` — 17 test files, 118 tests pass trên PostgreSQL local `thclinic_test`.
- `npm run build` — pass; routes `/patients`, `/api/clinical/patients` và `/api/clinical/patients/[id]` được build.
- Playwright smoke — pass: login → Dashboard → Bệnh nhân → tạo hồ sơ → duplicate warning → hủy popup → edit → đổi theme → logout → login lại → mở Danh sách thuốc.
- Development migration `20260921000021_clinical_patients` đã apply trên PostgreSQL local `thclinic`.

## Review Triage Log

| Source finding | Verdict | Disposition / evidence |
|---|---|---|
| Blind: duplicate candidates chưa có thao tác mở hồ sơ hiện có | medium | patch; thêm deep-link `Mở hồ sơ` mở đúng candidate trong tab mới. |
| Blind: confirm duplicate còn hiệu lực sau khi sửa form | medium | patch; reset candidates/confirmation ở mọi form change. |
| Blind: duplicate chỉ xét same-name khi có phone | false | Chính sách đã chốt cảnh báo theo tín hiệu identity đủ tin cậy; không có phone không đủ căn cứ để cảnh báo bắt buộc. |
| Blind: phoneRaw bị trim | low | patch; giữ raw non-empty đúng giá trị supplied. |
| Blind: phone tùy ý như `12-ab` được chấp nhận | false | Phone là field tùy chọn và không có policy block format trong intent; normalization không tự coi đó là số hợp lệ để merge. |
| Blind: tìm phone partial dạng `+84 912` có thể miss | medium | patch; thêm các biến thể `+84/84/0` cho truy vấn normalized. |
| Blind: DB chưa có CHECK birthDate/birthYear | medium | defer; domain/API là mutation boundary hiện tại, ghi hardening DB riêng trước migration production. |
| Blind: date validation dùng runtime/browser clock | medium | patch; domain và UI dùng `Asia/Ho_Chi_Minh`. |
| Blind: list trả thêm address/notes | low | defer; cần chốt privacy projection và cách edit/detail chung cho toàn clinical workspace. |
| Blind: popup thiếu focus error/trap/restore | medium | patch; thêm aria-describedby, focus lỗi đầu tiên, trap Tab và restore trigger. |
| Blind: edit conflict bỏ candidates | medium | patch; render candidate list và deep-link cho cả trạng thái edit. |
| Blind: patient-code format chưa được xác nhận | false | User đã approve checkpoint với `BNYYMMDD-001`; assumption đã được chấp thuận. |
| Blind: spec claim smoke test không có test file reproducible | defer | Manual Playwright smoke đã pass; repo chưa có UI test harness, ghi thành deferred work. |
| Edge: birthYear `0` bypass falsy check | medium | patch; kiểm tra giá trị defined/null rõ ràng. |
| Edge: malformed UUID đi tới Prisma thành 500 | medium | patch; parse UUID tại service và trả validation error. |
| Edge: page vượt safe integer | low | patch; thêm `safe()` cho page/pageSize. |
| Edge: phoneRaw mất whitespace nguồn | low | patch; cùng nguyên nhân với blind trim, đã sửa. |
| Edge: stale confirmation sau thay đổi form | medium | patch; cùng nguyên nhân đã sửa ở UI. |
| Edge: giới hạn 10 candidates trước khi filter tên | medium | patch; filter trước, cap sau. |
| Edge: concurrent create khác key có thể tạo duplicate | medium | defer; intent là cảnh báo có xác nhận và cho phép shared phone, cần policy khóa/identity rõ trước khi cứng hóa. |
| Edge: create page 2 refresh về page 1 | false | Code giữ `load(page, submittedSearch)`; finding không khớp implementation hiện tại. |
| Edge: localStorage bị browser block | low | defer; pattern dùng chung toàn inventory, cần shared preference adapter/test harness. |
| Edge: date validation lệch clinic timezone | medium | patch; cùng nguyên nhân đã sửa ở domain và UI. |
| Verification gap: `/patients` chưa có executable browser test | medium | defer; manual smoke pass, bổ sung khi tạo UI test harness chung. |
| Verification gap: duplicate warning UI chưa có test adoption | medium | defer; service/API và manual UI flow đã kiểm chứng, automation nằm trong deferred UI harness. |
| Verification gap: edit conflict chưa có regression assertion | medium | patch; thêm API integration test conflict và unchanged state. |

## Spec Change Log
