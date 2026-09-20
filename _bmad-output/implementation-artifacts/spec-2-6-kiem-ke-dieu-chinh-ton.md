---
title: 'Story 2.6 - Kiểm kê và điều chỉnh tồn'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'd7fbc41'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-5-stock-views-enhancement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Tồn hệ thống có thể lệch so với số lượng thực tế khi kiểm kê, nhưng hiện chưa có workspace để nhập số đếm, xem chênh lệch và ghi nhận điều chỉnh có lý do mà vẫn giữ audit trail.

**Approach:** Thêm submenu `Kiểm kê` trong `Quản lý kho`. Màn hình dùng các dòng tồn thuốc–lô–vị trí hiện có, cho chọn nhiều dòng và nhập số lượng thực tế; hệ thống tính chênh lệch trước khi xác nhận. Khi xác nhận, backend ghi các ledger append-only loại `DIEU_CHINH` với delta có dấu, lý do bắt buộc và cập nhật số dư trong cùng transaction.

## Boundaries & Constraints

**Always:** Đơn vị kiểm kê là đơn vị cơ sở; chỉ cho số thực tế không âm; chênh lệch bằng 0 không tạo ledger; preview phải thể hiện tồn hệ thống, thực tế và delta; request có idempotency key; retry không tạo bản ghi trùng; không cho kết quả tồn âm; actor lấy từ session; adjustment ledger phải truy được trong Thẻ kho và hiển thị tên người thực hiện.

**Never:** Không update/delete ledger; không ghi trực tiếp `STOCK_BY_LOCATION`; không sửa dữ liệu nhập kho đã xác nhận; không tự động bật FEFO hoặc xuất thuốc; không tạo workflow lưu nháp đợt kiểm kê riêng khi chưa có yêu cầu.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| PREVIEW | Chọn dòng tồn và nhập số thực tế | Hiển thị delta signed trước xác nhận | Reject số âm, số thập phân, lý do rỗng |
| CONFIRM | Nhiều dòng có delta và lý do | Ghi từng adjustment ledger, cập nhật số dư atomically | Không ghi một phần nếu một dòng lỗi |
| ZERO_DELTA | Số thực tế bằng tồn hệ thống | Không tạo ledger cho dòng đó | Hiển thị dòng không cần điều chỉnh |
| RETRY | Cùng idempotency key và payload | Trả kết quả cũ, không tạo ledger trùng | Conflict nếu payload khác |
| STALE_STOCK | Số dư đổi sau preview | Backend tính lại delta trên số dư hiện tại trước khi ghi | Trả lỗi để người dùng preview lại nếu request không còn hợp lệ |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- mở rộng movement type và lưu reason của adjustment; migration phải tương thích dữ liệu cũ.
- `src/server/inventory/domain/inventory-adjustment-command.ts` -- command riêng cho preview/confirm `DIEU_CHINH`, expected stock và idempotency fingerprint.
- `src/server/inventory/application/inventory-adjustment-service.ts` và `src/server/inventory/adapters/prisma-inventory-adjustment-repository.ts` -- transaction, idempotency, stale guard, audit và kiểm tra tồn âm.
- `src/app/api/inventory/adjustments/route.ts` -- entry point duy nhất cho điều chỉnh; `/api/inventory/ledger` legacy từ chối `DIEU_CHINH`.
- `src/app/inventory/stock/stock-management.tsx` -- cập nhật nhãn Thẻ kho để không mislabel adjustment.
- `src/app/components/clinic-shell.tsx` -- thêm submenu `Kiểm kê`.
- `src/app/inventory/count/page.tsx`, `count-management.tsx`, API adjustment mới -- UI preview/xác nhận theo các dòng tồn.
- `tests/inventory/*` -- test migration, validation, transaction, idempotency, delta và regression API cũ.

## Tasks & Acceptance

**Execution:**
- [x] Tạo migration/model contract cho `DIEU_CHINH` và `reason`.
- [x] Xây API preview/confirm adjustment, transaction và idempotency.
- [x] Xây UI Kiểm kê với chọn nhiều dòng, nhập thực tế, preview và xác nhận.
- [x] Cập nhật menu và Thẻ kho hiển thị điều chỉnh đúng dấu/tên.
- [x] Bổ sung integration tests và hồi quy nhập/xuất cũ.

**Acceptance Criteria:**
- Given dòng tồn hiện tại, when nhập số thực tế, then thấy tồn hệ thống, số thực tế và chênh lệch trước xác nhận.
- Given có chênh lệch hợp lệ, when xác nhận, then tạo adjustment ledger append-only và số dư mới khớp số thực tế.
- Given retry cùng lệnh, when server nhận lại, then không tạo adjustment ledger thứ hai.
- Given adjustment ledger, when xem Thẻ kho, then hiển thị `Điều chỉnh (+/-)`, delta có dấu, lý do và tên người thực hiện.

## Implementation Notes

Đã triển khai trên baseline `d7fbc41`. Điều chỉnh ghi `AuditEvent` cùng transaction với ledger và số dư; bảng Kiểm kê dùng chung pattern kéo-thả/điều chỉnh độ rộng cột của hệ thống.

## Verification

**Commands:**
- `npm run typecheck` -- không có lỗi TypeScript.
- `npm run lint` -- không có lỗi lint.
- `npm test` -- 13 test files, 83 tests pass.
- `npm run build` -- build production pass.

## Review Triage Log

- `patch`: xác nhận điều chỉnh ban đầu chưa tạo `AuditEvent`; đã thêm action `INVENTORY_ADJUSTMENT_CONFIRMED` trong cùng transaction và test actor/metadata.
- `patch`: bảng Kiểm kê ban đầu chưa có kéo-thả/điều chỉnh độ rộng cột; đã bổ sung table preferences riêng, không đổi contract nghiệp vụ.
- `patch`: request body JSON `null` và payload malformed đều đi qua validation response; không để lỗi runtime làm thành HTTP 500.
- `patch`: legacy `/api/inventory/ledger` từ chối `DIEU_CHINH`; adjustment chỉ được ghi qua endpoint có idempotency, actor session, stale guard và audit event.
- `patch`: fingerprint adjustment bao gồm `expectedQtyOnHand`, tránh coi precondition khác là replay hợp lệ.
- `patch`: bổ sung DB CHECK bắt buộc `reason`/`adjustment_id` cho `DIEU_CHINH`, index truy vấn theo adjustment, test qty delta bằng 0.
- `patch`: UI Kiểm kê chống response cũ ghi đè filter/preview mới và xóa selection khi đổi filter.
- `verified`: integration test đã bao phủ replay có delta, request đồng thời cùng key, stale stock, zero delta, audit và thẻ kho.
- `deferred`: chưa có browser smoke test component; typecheck, lint, integration tests và production build kiểm chứng contract/backend, browser verification giữ ở bước QA/UI tiếp theo.
- `deferred`: chưa có test mô phỏng lỗi giữa các dòng sau khi một dòng đã update trong cùng transaction; implementation vẫn dùng transaction nguyên tử và validate stale trước khi update.
