---
title: 'Story 2.7 - Chuyển vị trí, hủy thuốc và trả nhà cung cấp'
type: 'feature'
created: '2026-09-20'
status: 'in-review'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'c7c966edd46b13a42fd9e11b661a254eb96fdde7'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-6-kiem-ke-dieu-chinh-ton.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Kho cần ghi nhận chuyển thuốc giữa các tầng/vị trí, hủy thuốc hỏng hoặc hết hạn và trả thuốc cho nhà cung cấp mà không làm mất dấu vết hoặc tạo tồn âm. Hiện ledger mới có nhập, xuất và điều chỉnh; chưa có operation reference để ghép các vế và reverse an toàn.

**Approach:** Thêm workspace `Xử lý kho` với các thao tác `Chuyển vị trí`, `Hủy thuốc`, `Trả nhà cung cấp` và sửa sai lệnh đã post. Mỗi lệnh có idempotency key, lý do, actor và operation reference; chuyển vị trí ghi cặp giảm/tăng cùng transaction, hủy/trả ghi giảm, còn sửa sai reverse toàn bộ operation gốc rồi post payload đúng trong cùng transaction.

## Boundaries & Constraints

**Always:** Tất cả số lượng dùng đơn vị cơ sở; chỉ chọn thuốc/lô/vị trí đang hoạt động; nguồn phải đủ tồn; không cho nguồn và đích chuyển vị trí trùng nhau; hủy/trả chỉ ghi delta âm; các ledger cùng một lệnh có chung `operation_id`; ledger append-only; stock và ledger cùng transaction; retry cùng payload trả kết quả cũ, khác payload bị conflict; audit actor và lý do bắt buộc; operation đã post chỉ sửa bằng compensating entries. Sửa sai trong story này chỉ áp dụng cho operation 2.7 do chính workspace tạo.

**Never:** Không update/delete ledger cũ; không ghi trực tiếp stock ngoài application transaction; không cho hủy/trả/chuyển tự động từ kê toa; không tạo workflow nháp riêng; không cho sửa phiếu nhập đã xác nhận.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| TRANSFER | Nguồn đủ tồn, đích active, số lượng dương | Ghi một vế giảm và một vế tăng cùng operation reference; tổng tồn không đổi | Reject nguồn thiếu, đích trùng/inactive |
| DISPOSE | Lô/vị trí nguồn, số lượng, lý do hỏng/hết hạn | Ghi một ledger `HUY` delta âm | Reject số lượng vượt tồn hoặc lý do rỗng |
| SUPPLIER_RETURN | Lô/vị trí nguồn, số lượng, lý do | Ghi một ledger `TRA_NHA_CUNG_CAP` delta âm | Reject số lượng vượt tồn hoặc nguồn inactive |
| CORRECTION | Operation 2.7 đã post và payload thay thế hợp lệ | Reverse đủ các vế gốc rồi post payload thay thế atomically | Không reverse một phần; conflict nếu đã sửa sai |
| RETRY_RACE | Cùng key gửi lại/đồng thời | Một operation có hiệu lực, lần còn lại replay | Không tạo ledger đơn lẻ hoặc tồn âm |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và `prisma/migrations/` -- mở rộng taxonomy movement, operation request/reference và constraint liên kết ledger.
- `src/server/inventory/adapters/prisma-inventory-repository.ts` -- giữ path nhập/xuất cũ; không dùng generic ledger endpoint để bypass operation workflow.
- `src/server/inventory/adapters/prisma-inventory-adjustment-repository.ts` -- tham chiếu transaction/idempotency/audit của Story 2.6.
- `src/server/inventory/adapters/prisma-inventory-stock-repository.ts` -- reuse stock/lot/location read model cho form và lịch sử operation.
- `src/app/components/clinic-shell.tsx` -- thêm submenu workspace xử lý kho.
- `src/app/inventory/stock/stock-management.tsx` -- hiển thị movement type mới trong Thẻ kho.
- `src/app/inventory/operations/` và `src/app/api/inventory/operations/` -- UI/API operation workflow mới.
- `tests/inventory/` -- integration test transaction, negative stock, operation reference, correction, retry/concurrency và DB constraints.

## Tasks & Acceptance

**Execution:**
- [x] Chốt phạm vi sửa sai trong frozen intent và cập nhật sprint status.
- [x] Tạo model/migration operation request, movement type, operation reference và constraints.
- [x] Xây service/repository/API cho transfer, dispose, supplier return và correction atomically/idempotently.
- [x] Xây workspace UI theo pattern bảng/form hiện có; loại bỏ 3 dòng header dư ở các màn hình menu inventory.
- [x] Cập nhật Thẻ kho, menu và audit; thêm integration/database tests.

**Acceptance Criteria:**
- Given lô nguồn đủ tồn, when xác nhận chuyển vị trí, then vế giảm/tăng cùng operation reference được commit atomically và tổng tồn toàn kho không đổi.
- Given thuốc hỏng/hết hạn hoặc cần trả, when xác nhận số lượng và lý do, then tạo đúng loại ledger delta âm và không âm tồn.
- Given operation 2.7 đã post, when xác nhận sửa sai, then reverse đủ các vế rồi post payload mới, không sửa/xóa ledger cũ.
- Given retry hoặc concurrent request, when server xử lý, then chỉ một operation có hiệu lực và request còn lại replay đúng kết quả.
- Given mở `Tồn kho` hoặc `Kiểm kê`, when render, then không còn nhóm 3 dòng `eyebrow + tiêu đề + mô tả` dư ở đầu màn hình; bảng/filter vẫn hiển thị đúng.

## Implementation Notes

- Đã thêm workspace `Xử lý kho` với transfer, dispose, supplier return và correction; mọi operation có idempotency, actor, reason, audit và operation reference.
- Correction chỉ áp dụng operation do Story 2.7 tạo: ledger cũ giữ nguyên, các vế reverse và replacement được ghi atomically trong cùng transaction.
- Đã bổ sung database guards cho operation/movement mapping, reason không trắng, reversal chỉ thuộc correction và delta reversal khác 0.
- Đã loại bỏ nhóm header ba dòng dư ở các màn hình inventory theo bài học UI compact; menu `Quản lý kho` có submenu `Xử lý kho`.

## Spec Change Log

## Review Triage Log

| Finding | Disposition | Evidence / action |
|---|---|---|
| Stock loader chỉ lấy tối đa 100 dòng, có thể bỏ sót nguồn correction | patch | `loadAllStock()` tải hết các trang stock trước khi render workspace. |
| History operation bị giới hạn 100 dòng | patch | Bỏ hard cap trong `listOperations()`; actor ID được lọc trước khi query account. |
| UI có thể giữ trạng thái cũ sau khi post thành công | patch | Reload operation history và `router.refresh()` sau mutation. |
| Retry sau timeout có thể tạo idempotency key mới | patch | Key được tạo ở bước review và giữ nguyên trong lần confirm/retry. |
| Correction zero-stock không chọn được dòng | patch | Correction vẫn hiển thị stock zero và server xác thực lại tồn trong transaction. |
| Summary correction chưa nói rõ reverse/replacement | patch | Preview nêu operation gốc và số ledger reverse trước khi post replacement. |
| Thẻ kho chưa phân biệt transfer âm và reversal | patch | Stock card trả `qtyDelta`/`isReversal`, UI hiển thị nhãn và màu tương ứng. |
| Thiếu kiểm thử conflict idempotency, audit, correction HUY/TRẢ, GET/POST auth | patch | Đã bổ sung integration tests trong `inventory-operation-route.integration.test.ts`. |
| DB chưa chặn reason trắng, reversal sai loại hoặc delta reversal bằng 0 | patch | Migration 16/17 thêm checks/trigger; database constraint tests đã pass trên PostgreSQL thật. |
| Enum migration có thể fail khi cùng migration tạo type | rejected | Đã apply toàn bộ migration trên test database PostgreSQL thành công; không tái hiện finding. |
| `route: dispatch` bị hiểu là URL sai | rejected | Đây là route của workflow BMAD; URL runtime là `/inventory/operations`. |
| Production POST đang fail closed | rejected | Phù hợp policy production source-of-truth trong `AGENTS.md`; web chưa được phép ghi production. |
| Correction phải cho phép reverse ref inactive | rejected | Ref gốc là lịch sử cần reverse; các ref replacement do người dùng chọn vẫn được validate active. |
| UI/component test chưa có | deferred | Đã ghi vào `deferred-work.md`; repository chưa có UI test harness, cần làm ở task test infrastructure riêng. |

## Verification

**Commands:**
- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- pass: 14 test files, 93 tests.
- `npm run build` -- pass: Next.js production build, 29 static pages/routes generated.
