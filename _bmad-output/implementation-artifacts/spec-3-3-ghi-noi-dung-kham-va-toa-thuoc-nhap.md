---
title: 'Story 3.3 - Ghi nội dung khám và toa thuốc nháp'
type: 'feature'
created: '2026-09-21'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '307ccfa79d2167726ffddd3b1172368ad2c462c2'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-2-tao-workspace-luot-kham-va-toa-thuoc.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/clinical-template-baseline.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/architecture/architecture-THClinic-2026-09-19/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Popup lượt khám hiện chỉ lưu bệnh nhân và ngày khám, trong khi bác sĩ cần hoàn tất nội dung khám/siêu âm và toa thuốc ngay trong cùng một phiếu, tương đương luồng Transactions + MedicineTrans trên AppSheet.

**Approach:** Mở rộng popup thêm mới/chỉnh sửa và popup chi tiết thành một phiếu khám đầy đủ. Visit DRAFT lưu các trường lâm sàng đã xác nhận (`lý do khám`, `triệu chứng`, `dấu hiệu khám`, `chẩn đoán`, `kết luận`, `khuyến nghị`, `phí dịch vụ`); Prescription DRAFT hiện giữ tổng `0 VND` và được nối vào công thức tổng để sẵn sàng cho slice editor toa thuốc kế tiếp.

**Decision:** Phí dịch vụ do bác sĩ nhập tay, bước nhảy tăng/giảm 1.000 VND. Tổng tiền phiếu khám được tính bằng `phí dịch vụ + tổng toa thuốc`; trong thời điểm chưa có dòng toa, tổng toa thuốc mặc định là 0 VND. Khi triển khai dòng toa, phải nối lại công thức tổng này, không tạo một công thức tổng riêng.

**Always:** Chỉ DRAFT được chỉnh sửa; patient identity hiển thị qua quan hệ Patient, không nhân bản vào Visit; validation inline và giữ dữ liệu khi lỗi; giá tiền là integer VND, phí dịch vụ tăng/giảm theo bước 1.000 VND; tổng tiền luôn tính bằng `phí dịch vụ + tổng toa thuốc`; draft không ghi doanh thu, inventory ledger hoặc FEFO; mutation có audit không chứa PHI; UI dùng popup Epic 2, grid thẳng cột, theme sáng/tối, responsive và keyboard/focus.

**Never:** Không thêm/sửa/xóa dòng toa trong slice này; không đính kèm ảnh, không chốt version, không preview/in PDF, không kiểm tra/đề xuất FEFO và không phát thuốc; không hardcode giá dịch vụ trong UI; không ghi trực tiếp STOCK_BY_LOCATION/INVENTORY_LEDGER.

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| SAVE_DRAFT | Visit DRAFT, clinical fields và Prescription total hiện tại | Lưu nội dung, giữ Prescription đúng Visit và tính tổng `phí dịch vụ + tổng toa` | Validation theo field; rollback toàn bộ nếu update lỗi |
| EDIT_DRAFT | Visit DRAFT đã có nội dung | Popup hydrate đầy đủ; sửa nội dung/phí rồi lưu atomic | Không cho sửa Visit CONFIRMED/CANCELLED |
| READ_DETAIL | Visit bất kỳ | Popup read-only hiển thị nội dung khám, phí và toa đúng lượt | 404/401 theo contract hiện tại |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và migration mới -- thêm field lâm sàng và phí dịch vụ vào Visit; không sửa bảng inventory hoặc tạo PrescriptionLine trong slice này.
- `src/server/clinical/domain/visit-command.ts` -- mở rộng schema create/update cho clinical fields và phí; giữ invariant DRAFT/date/fee.
- `src/server/clinical/application/visit-service.ts` -- giữ use case Visit, điều phối parse và repository atomic update.
- `src/server/clinical/adapters/prisma-visit-repository.ts` -- include Visit clinical fields, transaction update và audit; giữ total toa hiện tại từ Prescription.
- `src/app/api/clinical/visits/[id]/route.ts` -- mở rộng PUT/GET serialization; giữ error contract/session guard.
- `src/app/visits/visits-workspace.tsx` và `src/app/globals.css` -- form clinical + prescription trong popup, detail read-only, grid/table UI Epic 2.
- `tests/clinical/visit.integration.test.ts` -- test atomic draft save, field/fee validation, status guard, audit và regression Epic 1–2.

## Tasks & Acceptance

**Execution:**

- [x] `prisma/schema.prisma` + migration -- thêm clinical fields và phí dịch vụ -- giữ migration additive.
- [x] `src/server/clinical/*` -- validate và lưu Visit/Prescription total atomic -- không side effect inventory/revenue.
- [x] `src/app/api/clinical/visits/[id]/route.ts` -- expose full draft read/update -- giữ 401/400/404/409 contract.
- [x] `src/app/visits/visits-workspace.tsx` + `src/app/globals.css` -- xây form/prescription/detail popup -- giữ UI lesson và no nested modal.
- [x] `tests/clinical/visit.integration.test.ts` -- bao phủ clinical fields, fee validation, total formula và regression paths -- chứng minh không ghi ledger.

**Acceptance Criteria:**

- Given Visit DRAFT, when bác sĩ nhập nội dung khám và lưu, then popup/detail hiển thị lại đúng dữ liệu đã lưu.
- Given Visit DRAFT và Prescription total hiện tại là 0, when bác sĩ nhập phí dịch vụ và lưu, then tổng tiền phiếu bằng phí dịch vụ.
- Given Prescription có tổng tiền ở slice sau, when mở lại phiếu, then tổng tiền phiếu vẫn bằng phí dịch vụ cộng tổng toa, không cần đổi công thức.
- Given Visit CONFIRMED/CANCELLED, when gửi mutation, then bị từ chối và database không đổi.
- Given lưu nháp thành công, then không tạo InventoryLedger, StockByLocation hoặc revenue entry.

## Implementation Notes

- Migration `20260921000023_clinical_visit_content` additive; không tạo dòng toa thuốc hoặc thay đổi bảng inventory.
- Tổng phiếu là giá trị dẫn xuất `serviceFeeVnd + prescription.totalAmountVnd`, nên tự nối đúng khi slice editor toa thuốc cập nhật tổng toa.
- Popup giữ dữ liệu trong state khi API validation lỗi; detail gọi API riêng để hydrate toàn bộ nội dung và chỉ cho chỉnh Visit `DRAFT`.

## Verification

**Commands:**

- `npm run typecheck` -- expected: không có lỗi TypeScript.
- `npm run lint` -- expected: không có lỗi ESLint.
- `npm test` -- expected: integration PostgreSQL và regression pass.
- `npm run build` -- expected: production build pass.

**Evidence:**

- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- pass: 18 test files, 128 tests trên PostgreSQL local `thclinic_test`.
- `npm run build` -- pass: route `/visits` và API clinical build thành công.

## Review Triage Log

- `false` — Finding yêu cầu bắt buộc tất cả field lâm sàng ngay khi lưu nháp; Story 3.3 cho phép draft chưa hoàn tất và chỉ khóa chỉnh sửa theo trạng thái, nên required-before-chốt thuộc slice sau.
- `patch` — Hash idempotency mới phải bao gồm clinical payload nhưng vẫn replay được request cũ dùng hash `patientId:visitDate`; đã thêm compatibility check ở service/repository và test payload khác bị conflict.
- `patch` — Detail fetch có thể trả response cũ sau khi mở lượt khác; đã thêm sequence guard, invalidate khi đóng/chuyển popup và guard loading/error.
- `patch` — Fee schema không được coerce boolean/array thành số 0; đã thay bằng union number/string + transform chặt và thêm test boolean.
- `patch` — `Prescription.totalAmountVnd` phải không âm để tổng phiếu không thành số âm; đã thêm migration additive `20260922000024_prescription_total_non_negative`.
- `defer` — Chưa có fault-injection test cho late transaction failure; transaction boundary đã tồn tại, còn harness test sẽ bổ sung riêng.
- `defer` — Chưa có browser/component test cho `VisitsWorkspace`; API/persistence đã được test, UI harness được ghi vào deferred work.
- `false` — Finding cho rằng list thiếu tie-breaker; code đã có `id desc` sau `visitDate` và `createdAt`.
- `false` — Finding cho rằng patient search/detail response bị stale; patient search đã có request sequence guard, detail đã được patch thêm sequence guard.
- `false` — Finding cho rằng localStorage write không bắt lỗi; cả đọc và ghi preference đều nằm trong `try/catch`.
- `false` — Finding cho rằng submit bỏ qua ngày khám rỗng; client kiểm tra `!visitDate` trước request và server vẫn giữ fallback ngày mặc định có chủ đích từ Story 3.2.
- `false` — Finding cho rằng form bị stacked modal hoặc mất focus; open create/edit đóng detail, detail close ref được focus và opener được khôi phục.
- `false` — Finding cho rằng audit update không có field list; audit đã ghi danh sách field không chứa PHI.
- `false` — Finding cho rằng test list chỉ kiểm status; test API hiện assert item, total, totalPages và serialized visitDate.
- `false` — Finding về npm test thất bại; lần chạy sandbox bị chặn Docker socket, lần chạy có quyền truy cập PostgreSQL đã pass 18 files/128 tests.
