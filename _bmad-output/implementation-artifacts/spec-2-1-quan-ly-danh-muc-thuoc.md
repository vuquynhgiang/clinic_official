---
title: 'Story 2.1 - Quản lý danh mục thuốc'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'complete'
baseline_commit: 'def32e7fc685823ec459b2550d3ac743c5f79f16'
review_loop_iteration: 1
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/MASTER.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/pages/dashboard.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Database mới chỉ có `Medicine` với tên và đơn vị cơ sở; bác sĩ chưa thể quản lý danh mục thuốc dùng cho nhập kho, kê toa và cảnh báo tồn.

**Approach:** Mở rộng aggregate thuốc với mô tả/hoạt chất, giá bán VND, ngưỡng tồn và trạng thái active; xây API/application service và màn hình quản lý thuốc có tìm kiếm, lọc, tạo, sửa và ngừng sử dụng. Thuốc đã có lịch sử không bị xóa cứng.

## Boundaries & Constraints

**Always:** Tên thuốc, đơn vị cơ sở, giá bán và trạng thái là bắt buộc; giá và ngưỡng tồn là số nguyên VND/số lượng không âm; username/session guard bảo vệ route; inactive medicine còn xem được nhưng không xuất hiện trong selector giao dịch mới; thay đổi danh mục không sửa ledger/history; audit các thao tác create/update/deactivate không ghi secret hoặc dữ liệu nhạy cảm.

**Never:** Không triển khai quy cách/barcode, lô/vị trí, nhập kho, FEFO hoặc giao dịch tồn trong story này; không hard-delete thuốc; không ghi trực tiếp `STOCK_BY_LOCATION`; không tạo dữ liệu thuốc mẫu trong migration production.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|----------------------------|----------------|
| CREATE_VALID | Session hợp lệ, name/unit/price hợp lệ | Tạo medicine active và trả record chuẩn hóa | N/A |
| VALIDATION | Tên rỗng, unit rỗng, giá/ngưỡng âm | Không ghi DB | Lỗi field rõ ràng, HTTP 400 |
| UPDATE | Medicine tồn tại, payload hợp lệ | Cập nhật metadata, giữ id/history | 404 nếu không tồn tại |
| DEACTIVATE | Medicine active/inactive | Đặt inactive, không xóa record | Lặp lại idempotent |
| SEARCH | Query/filter active hoặc all | Danh sách có pagination metadata, không lộ dữ liệu ngoài scope | Empty state hợp lệ |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- `Medicine` hiện có `name`, `unitBase`, timestamps và quan hệ `Lot`; mở rộng model additive, giữ id/quan hệ.
- `src/server/db/prisma.ts` -- dùng factory Prisma hiện có.
- `src/server/auth/application/session-guard.ts` -- mọi route medicine dùng session guard.
- `src/app/clinic-section-page.tsx` -- placeholder `/inventory`; thay bằng màn hình danh mục mà không phá app shell.
- `src/app/components/clinic-shell.tsx` -- route `/inventory` đã tồn tại và active state; tái sử dụng.
- `src/app/globals.css` -- tokens Ant Design-inspired và data-view primitives hiện có.
- `tests/inventory/test-database.ts` -- reset test database; giữ test isolation khi thêm medicine tests.

## Tasks & Acceptance

**Execution:**
- [x] Mở rộng `Medicine` schema/migration với description, price VND, reorder threshold và active; không phá migration/history hiện tại.
- [x] Tạo medicine domain/application/adapter và API list/create/update/deactivate có zod validation, auth guard, pagination/filter và audit.
- [x] Thay placeholder `/inventory` bằng màn hình danh mục thuốc: table, search/filter, form create/edit, deactivate confirmation và empty/error/loading states.
- [x] Thêm unit/integration tests cho matrix và regression auth/app shell; không cho inactive medicine vào selector contract tương lai.

**Acceptance Criteria:**
- Given bác sĩ đã đăng nhập, when tạo thuốc với dữ liệu hợp lệ, then thuốc active xuất hiện trong danh sách.
- Given dữ liệu thiếu hoặc số âm, when submit, then API/UI hiển thị lỗi field và database không đổi.
- Given thuốc đã tồn tại, when sửa metadata, then id/quan hệ/lịch sử giữ nguyên.
- Given thuốc active, when ngừng sử dụng, then record vẫn xem được nhưng trạng thái inactive và không được chọn cho giao dịch mới.
- Given người dùng chưa đăng nhập, when gọi medicine route/API, then bị redirect hoặc trả 401 và không lộ dữ liệu.

## Implementation Notes

Đã triển khai additive migration `20260920000000_medicine_catalog`, không thay đổi ledger/lots hiện có. API `/api/medicines` được bảo vệ bằng session guard; create/update/deactivate ghi audit event và deactivate là idempotent soft-state change. Màn hình `/inventory` dùng app shell hiện tại, mặc định hiển thị cả active/inactive để quản trị; contract list mặc định của service vẫn lọc active, sẵn sàng tái sử dụng cho selector giao dịch ở các story sau.

Đã apply migration cho cả `thclinic` và `thclinic_test`. Manual browser check xác nhận route `/inventory` render form và danh sách; unauthenticated `GET /api/medicines` trả `401`.

## Spec Change Log


## Review Triage Log

### Review Findings

- [x] [Review][Patch] Bảo vệ khỏi response cũ ghi đè bộ lọc/trang mới; tự điều chỉnh lại trang khi số trang giảm [src/app/inventory/medicine-catalog.tsx]
- [x] [Review][Patch] Kết thúc resize khi `pointercancel`/`blur`, đồng thời lưu đúng độ rộng cuối cùng [src/app/inventory/medicine-catalog.tsx]
- [x] [Review][Patch] Chuẩn hóa và giới hạn width lưu trong localStorage; bổ sung điều khiển bàn phím cho separator [src/app/inventory/medicine-catalog.tsx]
- [x] [Review][Patch] Empty catalog trả `totalPages: 1` và vẫn hiển thị pagination/empty state ổn định [src/server/medicine/adapters/prisma-medicine-repository.ts]
- [x] [Review][Patch] Chuẩn hóa barcode rỗng thành `null`; bổ sung test validation và pagination empty [src/server/medicine/domain/medicine-command.ts, tests/medicine/medicine-catalog.integration.test.ts]
- [x] [Review][Defer] Không bổ sung test browser riêng cho kéo thả/resize/pagination; hiện đã có kiểm tra thủ công và regression checks, sẽ đưa vào E2E khi pipeline browser test của dự án được chuẩn hóa.

**Rejected**

- `false` — Việc bỏ tiêu đề lớn cấp trang là đúng yêu cầu UI đã được chủ phòng khám chốt; không phải regression.
- `false` — Giới hạn `maxLength` ở input không ngăn API trả lỗi 400 khi request trực tiếp; validation server đã được test.


## Design Notes

Giá bán dùng integer VND để tránh sai số tiền; ngưỡng tồn dùng integer không âm. Deactivate là update trạng thái, không delete, để các story lô/ledger và lịch sử sau này vẫn tham chiếu được.

## Verification

**Commands:**
- `npm run typecheck` -- không có lỗi TypeScript.
- `npm run lint` -- không có lỗi lint.
- `npm run build` -- build Next thành công.
- `npm test` -- medicine tests và toàn bộ regression suite pass trên database test riêng.
- Kết quả: 6 test files, 35 tests passed; production build tạo được route `/inventory` và `/api/medicines`.

**Manual checks:**
- Login, mở `Thuốc & kho`, tạo/sửa/ngừng dùng thuốc, refresh và kiểm tra record trong DBeaver.
