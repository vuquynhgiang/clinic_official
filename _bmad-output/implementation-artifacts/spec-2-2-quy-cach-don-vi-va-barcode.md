---
title: 'Story 2.2 - Quy cách, đơn vị và barcode'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '74794a09212e8f2f149155004442e60ddabc6af7'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-1-quan-ly-danh-muc-thuoc.md'

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 2.1 đã có một barcode và một hệ số quy đổi trên thuốc, nhưng chưa có lịch sử hiệu lực để bảo toàn cách quy đổi khi dữ liệu thay đổi; các luồng nhập kho/kê toa sau chưa có contract tra cứu barcode theo quy cách.

**Approach:** Bổ sung mô hình quy cách có hiệu lực theo thời gian, liên kết barcode với đúng thuốc và quy cách, đồng thời cung cấp contract tra cứu để các story nhập kho và kê toa dùng chung. Giữ dữ liệu hiện tại của Story 2.1 tương thích khi chuyển sang mô hình mới.

**Decision:** Quản lý quy cách ngay trong popup danh mục thuốc, giữ một entry point đơn giản cho phòng khám một người dùng; chưa tạo màn hình quản lý riêng.

## Boundaries & Constraints

**Always:** Hệ số quy đổi là số nguyên dương; mỗi barcode chỉ thuộc tối đa một quy cách đang hiệu lực; không xóa lịch sử quy cách/barcode đã được tham chiếu; mọi thay đổi có actor và audit; các luồng sau phải nhận được thuốc, quy cách và hệ số quy đổi chuẩn hóa.

**Never:** Không triển khai lô, vị trí, nhập kho, tồn, FEFO hoặc kê toa; không sửa ledger/history; không cho barcode trùng hiệu lực; không tự thay đổi dữ liệu production AppSheet trước cutover.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|-----------------------------|----------------|
| CREATE_PACKAGE | Thuốc active, hệ số > 0, thời điểm bắt đầu hợp lệ | Tạo quy cách và trả version hiệu lực | 400 nếu dữ liệu không hợp lệ |
| OVERLAP | Quy cách cùng thuốc có khoảng hiệu lực chồng nhau | Không tạo/cập nhật được version chồng lấn | 409, nêu quy cách đang hiệu lực |
| BARCODE_REASSIGN | Barcode đang thuộc quy cách hiệu lực | Từ chối gán cho thuốc/quy cách khác | 409, không đổi DB |
| LOOKUP | Barcode hợp lệ tại thời điểm tra cứu | Trả đúng thuốc, quy cách và hệ số | 404 nếu không tìm thấy hoặc hết hiệu lực |
| EMPTY_BARCODE | Barcode rỗng hoặc chỉ có khoảng trắng | Không tạo liên kết barcode | Chuẩn hóa thành không có barcode |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- đã có `Medicine` với `barcode`, `unitBase`, `conversionUnit` và quan hệ `Lot`; cần mở rộng additive, không phá khóa ngoại inventory.
- `src/server/medicine/domain/medicine-command.ts` -- validation enum đơn vị, barcode và hệ số hiện tại; tái sử dụng các rule dương/chuẩn hóa.
- `src/server/medicine/application/medicine-service.ts` -- contract service hiện tại; bổ sung use case quy cách/lookup mà không đổi API catalog đang dùng.
- `src/server/medicine/adapters/prisma-medicine-repository.ts` -- transaction/audit pattern cho medicine; tái sử dụng boundary và mapping Prisma.
- `src/app/inventory/medicine-catalog.tsx` -- entry point UI danh mục, popup form và table; giữ design system, theme, pagination, resize/reorder đã có.
- `tests/medicine/medicine-catalog.integration.test.ts` -- test database thật và fixture doctor/medicine; mở rộng cho migration, overlap, unique barcode và lookup.
- `tests/inventory/database-constraints.integration.test.ts` -- regression cho quan hệ medicine/lot/ledger; không làm thay đổi contract tồn kho.

## Tasks & Acceptance

**Execution:**
- [x] `prisma/schema.prisma` và migration -- thêm bảng/version quy cách và barcode hiệu lực, giữ tương thích dữ liệu Story 2.1.
- [x] `src/server/medicine/domain/*`, `application/*`, `adapters/*`, `src/app/api/medicines/*` -- thêm command, transaction, audit và endpoint quản lý/lookup.
- [x] `src/app/inventory/medicine-catalog.tsx` và bảng/form liên quan -- cho phép xem/thêm/ngừng hiệu lực quy cách theo entry point đã chốt, giữ style dùng chung.
- [x] `tests/medicine/*` và regression inventory -- bao phủ validation, overlap, barcode reassignment, lookup, empty state và không phá Story 2.1.

**Acceptance Criteria:**
- Given thuốc active, when bác sĩ tạo quy cách với hệ số hợp lệ, then quy cách được lưu với thời gian hiệu lực và hiển thị đúng.
- Given một quy cách đang hiệu lực, when tạo version mới, then version cũ được kết thúc hiệu lực theo rule đã chốt và không mất lịch sử.
- Given barcode đang hiệu lực, when gán lại cho quy cách khác, then hệ thống từ chối nếu thời gian hiệu lực bị trùng.
- Given barcode hợp lệ, when API lookup được gọi, then trả đúng thuốc/quy cách/hệ số để luồng nhập kho và kê toa tái sử dụng.
- Given regression của Story 2.1, when chạy toàn bộ test, then CRUD catalog, auth guard, audit và quan hệ inventory vẫn pass.

## Implementation Notes

Đã thêm `MedicineSpecification` version hóa theo `effective_from/effective_to`; migration tạo snapshot ban đầu từ các field Story 2.1. Create/update medicine tự ghi version và đóng version hiện tại trong cùng transaction; endpoint `/api/medicines/lookup` phục vụ tra cứu barcode đang hiệu lực và `/api/medicines/specifications` phục vụ xem/tạo version. Popup sửa thuốc hiển thị lịch sử quy cách. Test reset xóa specification trước medicine để giữ regression inventory ổn định.

## Spec Change Log

## Review Triage Log

### Review Findings

- [x] [Review][Patch] Bảo vệ khoảng hiệu lực quy cách và barcode khỏi overlap/race bằng exclusion constraints PostgreSQL; bổ sung test conflict [prisma/migrations/20260920000003_medicine_specification_guards/migration.sql]
- [x] [Review][Patch] Không cho tạo quy cách cho thuốc inactive hoặc trước ngày tạo thuốc; không đóng nhầm version tương lai khi sửa catalog [src/server/medicine/adapters/prisma-medicine-repository.ts]
- [x] [Review][Patch] Đồng bộ field hiện tại của Medicine khi tạo quy cách đang hiệu lực; chuẩn hóa lỗi POST thành 404/409/500 phù hợp [src/server/medicine/adapters/prisma-medicine-repository.ts, src/app/api/medicines/specifications/route.ts]
- [x] [Review][Patch] Bổ sung HTTP-boundary tests cho lookup/list/create specification và chống response lịch sử cũ ghi đè modal hiện tại [tests/medicine/medicine-specification-route.integration.test.ts, src/app/inventory/medicine-catalog.tsx]
- [x] [Review][Defer] Chưa hỗ trợ tái sử dụng barcode lịch sử qua một quy cách hữu hạn độc lập với field barcode hiện tại của Medicine; sẽ chốt lại khi nghiệp vụ barcode/lô nhập kho cần ngày hiệu lực hữu hạn.

**Rejected**

- `false` — Migration specification chạy sau migration catalog chứa sẵn enum, barcode, unit_base và conversion_unit; không có lỗi thứ tự trên database hiện tại.
- `false` — Popup hiện tại tạo version mới khi thay đổi barcode/đơn vị/hệ số và tự kết thúc version đang hiệu lực; không cần thêm màn hình lifecycle riêng trong scope một entry point.
- `false` — Resize lưu trực tiếp ref ở mỗi pointermove nên pointerup dùng độ rộng cuối cùng; không còn lỗi lag state như nhận định.

## Design Notes

Quy cách phải là dữ liệu có version vì hệ số quy đổi được snapshot cùng nghiệp vụ tồn kho/kê toa sau này; thay đổi cấu hình hiện tại không được làm sai lịch sử đã phát sinh. Barcode được xem như định danh tra cứu có thời hạn, không phải dữ liệu được phép ghi đè tự do.

## Verification

**Commands:**
- `npm run typecheck` -- expected: không có lỗi TypeScript.
- `npm run lint` -- expected: không có lỗi lint.
- `npm run build` -- expected: build thành công.
- `npm test` -- expected: toàn bộ integration/regression tests pass trên PostgreSQL test; kết quả hiện tại 7 test files, 43 tests passed.
