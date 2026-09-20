---
title: 'Story 2.3 - Quản lý kho, kệ, tầng và lô thuốc'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'e956fb6'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-2-quy-cach-don-vi-va-barcode.md'

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Hệ thống đã có bảng vị trí và lô nền tảng nhưng chưa có cách quản lý cấu trúc kho thực tế và chưa kiểm soát số lô/hạn dùng trước khi nhập kho.

**Approach:** Chuẩn hóa mô hình một kho–một kệ–bốn tầng bằng mã vị trí duy nhất, cung cấp CRUD/soft-disable vị trí và quản lý lô theo thuốc với hạn dùng hợp lệ. Không cho tắt vị trí đang có tồn và không cho tạo lô trùng thuốc/số lô.

## Boundaries & Constraints

**Always:** Location/Lot mutation có auth, actor và audit; vị trí chỉ inactive khi không còn `StockByLocation.qtyOnHand > 0`; lot thuộc thuốc active, số lô không rỗng, hạn dùng không trước ngày hiện tại; không hard-delete dữ liệu đã tham chiếu.

**Never:** Không nhập kho, không ghi ledger, không tính tồn/FEFO, không tự tạo dữ liệu production AppSheet; các mutation tồn kho vẫn chỉ đi qua ledger ở story sau.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error |
|---|---|---|---|
| INIT_LOCATIONS | Một kho, kệ A, tầng 1–4 | Tạo 4 mã vị trí duy nhất, idempotent | 409 nếu xung đột |
| DISABLE_IN_USE | Vị trí có số dư > 0 | Từ chối inactive | 409 |
| CREATE_LOT | Thuốc active, lotNumber, expiry tương lai | Tạo lot | 400 nếu hạn không hợp lệ |
| DUPLICATE_LOT | Cùng thuốc + số lô | Không đổi DB | 409 |
| INACTIVE_MEDICINE | Thuốc inactive | Không tạo lot mới | 409 |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- `Location`, `Lot`, `StockByLocation` và quan hệ ledger hiện có; additive fields/indexes, không đổi ledger.
- `src/server/auth/application/session-guard.ts` -- auth guard dùng chung.
- `src/server/medicine/adapters/prisma-medicine-repository.ts` -- pattern repository/transaction/audit.
- `src/app/inventory/medicine-catalog.tsx` -- route entry hiện tại; giữ app shell và design tokens.
- `tests/inventory/test-database.ts` -- reset phải xóa lot/location trước medicine và giữ isolation.
- `tests/inventory/database-constraints.integration.test.ts` -- regression FK/unique inventory.

## Tasks & Acceptance

**Execution:**
- [x] `prisma/schema.prisma` + migration -- bổ sung shelf/level/location contract, indexes và constraint lô/hạn.
- [x] `src/server/inventory/location/*`, `src/server/inventory/lot/*`, API routes -- list/create/disable location, init 4 tầng, list/create lot, audit và transaction.
- [x] `src/app/inventory/*` -- thêm khu vực quản lý vị trí/lô dùng chung shell, state loading/empty/error và confirm disable.
- [x] `tests/inventory/*` -- bao phủ matrix, auth, idempotent init và regression Story 2.1/2.2.

**Acceptance Criteria:**
- Given phòng khám mới, when khởi tạo cấu trúc kho, then có đúng 4 tầng với mã duy nhất và retry không tạo trùng.
- Given vị trí có tồn, when disable, then API trả conflict và vị trí vẫn active.
- Given thuốc active, when tạo lot hợp lệ, then lot xuất hiện và audit được ghi.
- Given hạn dùng quá khứ hoặc số lô trùng, when submit, then DB không đổi và lỗi nêu cách sửa.
- Given thuốc inactive, when tạo lot, then hệ thống từ chối.

## Implementation Notes

Đã apply migration `20260920000004_location_lot_management` cho development và test. API `/api/inventory/locations` khởi tạo idempotent Kho chính/Kệ A/Tầng 1–4, list và disable có kiểm tra tồn; API `/api/inventory/lots` tạo/lọc lô, kiểm tra thuốc active, hạn dùng và audit. UI inventory đã có khu vực khởi tạo 4 tầng và thêm lô.

## Spec Change Log
## Review Triage Log
## Design Notes

Mã vị trí dùng dạng `KHO-01-KỆ-A-T01` đến `T04` để người dùng đọc được ngay; tầng là số nguyên 1–4 trong slice hiện tại, nhưng schema vẫn giữ contract để mở rộng sau cutover.

## Verification

**Commands:**
- `npm run typecheck` -- success.
- `npm run lint` -- success.
- `npm test` -- all integration tests pass.
- `npm run build` -- production build succeeds.
- Kết quả: 8 test files, 46 tests passed.
