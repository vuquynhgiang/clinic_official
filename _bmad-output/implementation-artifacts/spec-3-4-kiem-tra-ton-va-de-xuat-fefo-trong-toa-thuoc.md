---
title: 'Story 3.4 - Kiểm tra tồn và đề xuất FEFO trong toa thuốc'
type: 'feature'
created: '2026-09-22'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'e39160e45f2f2deeeb3f578fb31a75e12cb88601'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-3-ghi-noi-dung-kham-va-toa-thuoc-nhap.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/architecture/architecture-THClinic-2026-09-19/ARCHITECTURE-SPINE.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Bác sĩ cần biết toa có đủ thuốc trong tồn hiện tại hay không và nếu đủ thì nên lấy lô/vị trí nào trước. Hiện hệ thống chưa có dòng toa hoặc allocator FEFO nên chỉ hiển thị tổng toa 0 VND, chưa thể kiểm tra khả dụng.

**Approach:** Bổ sung `PrescriptionLine` tối thiểu trong toa nháp (thuốc, số lượng đơn vị cơ sở, quy cách snapshot, đơn giá snapshot và tạm tính), sau đó tạo preview FEFO read-only ở backend. Preview đọc tồn theo thuốc/lô/vị trí, loại lô không hợp lệ và phân bổ theo hạn dùng gần nhất; UI hiển thị dòng toa, tổng toa và kết quả preview ngay trong popup lượt khám. Preview không đổi trạng thái toa, không ghi ledger và không trừ tồn.

**Decision:** Story này triển khai luôn editor dòng toa tối thiểu để FEFO có input thật. `PrescriptionLine` lưu `medicineId`, `quantityBase`, `unitBaseSnapshot`, `conversionUnitSnapshot` và `unitPriceVndSnapshot`; tổng dòng/toa là giá trị tính lại từ số lượng × đơn giá snapshot và tự nối vào công thức tổng phiếu ở Story 3.3. Lô chỉ được phân bổ khi `expiryDate > clinicDate`; lô hết hạn đúng ngày hiện tại bị loại.

**Always:** Chỉ dùng số lượng đơn vị cơ sở dạng số nguyên dương; candidate phải đúng thuốc–lô–vị trí, tồn dương, thuốc/vị trí active và lô còn hạn; thứ tự deterministic theo hạn dùng, ngày nhập đầu tiên, số lô, mã vị trí rồi id; có thể chia qua nhiều lô/vị trí nhưng không được phân bổ trùng tồn giữa các dòng cùng thuốc; thiếu tồn trả kết quả rõ ràng nhưng không phải lỗi hệ thống; backend là source of truth; dùng clinic clock `Asia/Ho_Chi_Minh`; chỉ toa `DRAFT` được sửa/preview; giữ theme/grid/popup/keyboard của Epic 2; không để preview tạo side effect.

**Never:** Không tự động phát thuốc, không ghi `INVENTORY_LEDGER`, không update trực tiếp `STOCK_BY_LOCATION`, không dùng kết quả preview cũ để xác nhận phát, không sửa luồng `HUY`/`TRA_NHA_CUNG_CAP`, không chốt version hoặc tạo PDF trong story này.

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| FULL_STOCK | Toa nháp có dòng thuốc, tồn hợp lệ đủ | Trả allocation FEFO đầy đủ, `fullyAvailable=true` | N/A |
| SPLIT_STOCK | Một lô thiếu, các lô/vị trí sau còn tồn | Chia allocation theo thứ tự, tổng đúng số yêu cầu | Không ghi kho |
| EXCLUDED_STOCK | Lô hết hạn, thiếu hạn, tồn 0, thuốc/vị trí inactive | Không phân bổ; trả `excluded` với reason code | Vẫn trả preview 200 nếu request hợp lệ |
| SHORTAGE | Tổng tồn hợp lệ nhỏ hơn số kê | `fullyAvailable=false`, trả shortage theo từng dòng | Không tạo ledger hoặc thay đổi DB |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- thêm `PrescriptionLine` liên kết Prescription/Medicine; `Lot`, `StockByLocation`, `Medicine`, `Location` là nguồn dữ liệu FEFO.
- `src/server/inventory/application/inventory-stock-service.ts` và `src/server/inventory/adapters/prisma-inventory-stock-repository.ts` -- tái sử dụng type/quan hệ đọc tồn; không dùng sort hiện tại làm FEFO.
- `src/server/inventory/domain/inventory-alert-command.ts` -- tái sử dụng `clinicDateFor`, `daysUntilExpiry`, `dateOnlyFromDate`.
- `src/server/clinical/*` và `src/app/visits/visits-workspace.tsx` -- điểm nối editor dòng toa, tổng toa và preview vào popup Story 3.3.
- `src/app/api/inventory/stock/route.ts` -- contract stock hiện có chỉ là list/report, cần route preview riêng.
- `tests/inventory/*` và `tests/clinical/visit.integration.test.ts` -- pattern PostgreSQL/auth/idempotency; chưa có test FEFO hoặc prescription allocation.

## Tasks & Acceptance

**Execution:**

- [x] `prisma/schema.prisma` + migration -- thêm `PrescriptionLine` và quan hệ Medicine/Prescription, giữ snapshot đơn vị/giá -- không sửa ledger.
- [x] `src/server/clinical/domain/prescription-command.ts`, `src/server/clinical/application/prescription-service.ts`, `src/server/clinical/adapters/prisma-prescription-repository.ts` -- tạo/sửa/xóa dòng toa DRAFT, tính tổng dẫn xuất và validate active medicine -- không lưu dữ liệu tính lại.
- [x] `src/server/inventory/domain/fefo-preview-command.ts`, `src/server/inventory/application/fefo-preview-service.ts`, `src/server/inventory/adapters/prisma-fefo-preview-repository.ts` -- tạo contract/application FEFO preview, validate trạng thái và số lượng -- chỉ đọc, deterministic.
- [x] `src/app/api/clinical/visits/[id]/prescription/route.ts` và `src/app/api/clinical/visits/[id]/prescription/lines/[lineId]/route.ts` -- expose CRUD dòng toa với session/error contract -- chỉ DRAFT được mutation.
- [x] `src/app/api/clinical/visits/[id]/prescription/preview/route.ts` -- trả action result FEFO 200/400/404/409 đúng contract -- không mutation.
- [x] `src/app/visits/visits-workspace.tsx` + `src/app/globals.css` -- thêm section dòng toa/nút kiểm tra tồn/bảng allocation, giữ UI lesson -- không nested modal.
- [x] `tests/clinical/*` và `tests/inventory/*` -- test đủ/thiếu/chia lô/loại lô/tie-break/no ledger -- chạy PostgreSQL thật.

**Acceptance Criteria:**

- Given Visit/Prescription DRAFT, when bác sĩ chọn thuốc và nhập số lượng cơ sở hợp lệ, then dòng toa được lưu đúng Prescription, snapshot quy cách/giá và cập nhật tổng toa.
- Given dòng toa đã có, when bác sĩ chỉnh sửa hoặc xóa dòng, then chỉ toa của lượt khám hiện tại thay đổi và tổng toa/ tổng phiếu được tính lại.
- Given toa nháp có dòng thuốc hợp lệ, when bác sĩ bấm kiểm tra tồn, then backend trả allocation FEFO deterministic theo từng dòng.
- Given một dòng thiếu ở lô trước, when còn lô/vị trí khác, then hệ thống chia đủ qua nhiều allocation và không phân bổ trùng tồn.
- Given lô hết hạn/thiếu hạn/tồn 0 hoặc thuốc-vị trí inactive, when preview, then không chọn lô và hiển thị reason code.
- Given tổng tồn không đủ, when preview, then trả 200 với shortage và `fullyAvailable=false`, không ghi ledger/đổi số dư.
- Given preview lặp lại cùng dữ liệu tồn, then kết quả cùng thứ tự và cùng tổng allocation.
- Given thuốc inactive, toa không ở DRAFT hoặc quantity không hợp lệ, when gửi mutation/preview, then API từ chối và database không đổi.

## Implementation Notes

- `PrescriptionLine` lưu snapshot đơn vị/quy cách/giá; tổng dòng và tổng toa vẫn được tính lại từ line, đồng thời cập nhật `Prescription.totalAmountVnd` trong cùng transaction.
- Các mutation dòng toa khóa cặp Visit/Prescription bằng `FOR UPDATE`; preview FEFO chỉ đọc, loại hạn dùng `<= clinicDate`, không ghi ledger hoặc thay đổi số dư.
- UI popup giữ compact layout của Epic 2, có field-level error cho lookup thuốc, request guard chống stale response, bảng toa/FEFO có reorder/resize cột, keyboard focus và lưu preference theo browser.

## Verification

**Commands:**

- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- pass: 20 test files, 136 tests, PostgreSQL test database và migration đã chạy.
- `npm run build` -- pass: Next.js production build, gồm các route prescription/FEFO.

## Review Triage Log

| Finding | Verdict | Evidence / disposition |
|---|---|---|
| Race khi status Visit/Prescription đổi trong lúc mutation dòng toa | medium / patch | Đã khóa aggregate Visit/Prescription bằng `FOR UPDATE` trong transaction trước khi kiểm tra DRAFT và refresh tổng. |
| Refresh tổng tiền có thể đọc snapshot concurrent | medium / patch | Cùng lock aggregate và refresh trong transaction; test tổng tiền sau create/update/delete đã bổ sung. |
| Đổi visit có thể hiển thị dòng toa cũ | medium / patch | `activateVisit` clear state và tăng request token; response chỉ được apply cho visit đang active. |
| Preview FEFO cũ có thể ghi đè visit mới | medium / patch | Có `previewRequestRef` và `activeVisitIdRef`; response/error/loading đều có guard. |
| Mutation dòng toa cũ có thể ghi đè visit mới | medium / patch | Có mutation token và guard theo visit trước `applyPrescription`. |
| Bấm kiểm tra tồn trong lúc đang sửa dòng | medium / patch | `canPreview` bị chặn khi line đang edit hoặc saving; thay đổi input cũng invalidate preview. |
| Lookup thuốc lỗi nhưng UI không báo | low / patch | Thêm state lỗi theo field, `aria-invalid`, `role=alert` và nút `Thử lại`. |
| Bảng toa/FEFO thiếu reorder, resize, keyboard và preference | medium / patch | Dùng hook preference cục bộ, kéo-thả cột, resize pointer/Arrow keys, focus-visible và scroll ngang. |
| Test uniqueness chỉ ghép `stockId:quantity` | medium / patch | Đã assert uniqueness trực tiếp trên danh sách `stockId`. |
| Test lặp preview chỉ kiểm tra HTTP 200 | medium / patch | Đã so sánh toàn bộ payload route giữa hai lần gọi. |
| Test chưa cover đổi medicine và snapshot | medium / patch | Đã thêm medicine khác với unit/conversion/price khác và assert snapshot/tổng. |
| Test chưa cover isolation nhiều medicine và toàn bộ tie-break | medium / patch | Đã thêm fixture hai medicine và test expiry/received/lot/location/id. |
| Test route PUT/DELETE thiếu session contract | low / patch | Đã thêm kiểm tra 401 cho PUT và DELETE. |
| Preview toa rỗng có thể trả `fullyAvailable=true` | medium / patch | API từ chối 409 khi toa DRAFT chưa có dòng thuốc; có integration test. |
| `INACTIVE_MEDICINE` trong excluded không reachable với contract hiện tại | false | Mutation và preview đều từ chối toa chứa medicine inactive theo acceptance; candidate dùng cùng bản ghi Medicine nên không thể vừa là thuốc của toa active vừa inactive. |
| Giới hạn lookup đúng 100 thuốc | false | Quy mô nghiệp vụ đã chốt khoảng 100 loại thuốc; page size 100 đáp ứng scope hiện tại, chưa mở rộng pagination/search trong story này. |
| Tràn số ở giá trị cực đại của PostgreSQL Int/JS safe integer | low / rejected | Không xảy ra trong quy mô vận hành đã chốt và không phải luồng dữ liệu thực tế của story; giữ giới hạn quantity/schema hiện có. |
| `Implementation Notes` và kết quả kiểm chứng chưa được ghi | low / patch | Đã cập nhật phần ghi chú và kết quả lệnh thực tế trong spec này. |
