---
title: 'Chuẩn hóa phiếu kho, notification và nghiệp vụ xuất kho trước nghiệm thu Epic 2'
type: 'feature'
created: '2026-09-20'
status: 'done'
baseline_commit: '59e0e26'
route: 'dispatch'
review_loop_iteration: 1
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-4-phieu-nhap-kho.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-6-kiem-ke-dieu-chinh-ton.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-7-chuyen-vi-tri-huy-tra-nha-cung-cap.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-8-canh-bao-han-dung-ton-thap-va-bao-cao-ton.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Các nghiệp vụ kho hiện có logic đúng ở backend nhưng UI còn tách rời: kiểm kê chưa có phiếu lưu nháp, chuyển/hủy/trả đang thao tác trực tiếp, Xuất kho chưa có nghiệp vụ, và Cảnh báo đang là submenu thay vì notification. Điều này làm khó truy vết, sửa phiếu nháp và tạo trải nghiệm không đồng nhất với Nhập kho.

**Approach:** Chuẩn hóa các nghiệp vụ thành workspace danh sách phiếu + nút `Thêm mới` mở popup header/detail; phiếu nháp được sửa, phiếu đã xác nhận không sửa trực tiếp và thao tác hủy không ghi ledger. Giữ contract subtype riêng cho receipt/count/transfer/dispatch, dùng chung quy tắc trạng thái, idempotency, preview, table preferences và thông báo lỗi.

## Boundaries & Constraints

**Always:** Cảnh báo được tính động từ read-model hiện tại, hiển thị như notification trong app và click notification điều hướng tới `/reports?tab=stock`; không tạo bảng notification/lịch sử đã đọc hoặc nguồn dữ liệu cảnh báo thứ hai. Kiểm kê có mã `KK<ddMMyy>-NNN`, ngày tạo, lý do, detail dòng tồn và preview trước xác nhận. Chuyển kho có mã `CK<ddMMyy>-NNN`, detail nguồn/đích/số lượng và xác nhận transaction. Xuất kho có mã `XK<ddMMyy>-NNN`, loại `Hủy thuốc` hoặc `Trả nhà cung cấp`, detail theo loại và xác nhận transaction. Chỉ phiếu `DRAFT` được chỉnh; `CONFIRMED/CLOSED` khóa dữ liệu; `CANCELLED` không ghi hoặc đảo ledger mới. Mọi list có pagination, kéo thả cột, resize/persistence; mọi form nghiệp vụ dùng button `Thêm mới` và popup.

**Never:** Không xóa/sửa ledger append-only; không ghi trực tiếp `STOCK_BY_LOCATION`; không ép bốn subtype vào một bảng detail đa năng; không bật phát thuốc từ toa/FEFO trong change này; không gửi email/Zalo tự động; không bỏ route báo cáo tồn hiện có.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| NOTIFICATION | Có cảnh báo hạn/tồn thấp | Bell hiển thị badge; click item mở `/reports?tab=stock` | API lỗi có trạng thái retryable, không làm hỏng shell |
| COUNT_DRAFT | Phiếu kiểm kê nháp, chọn nhiều dòng tồn và nhập số thực tế | Lưu header/detail/lý do; mở lại cho sửa; preview hiển thị chênh lệch | Không cho lưu dòng trùng hoặc số âm |
| TRANSFER | Phiếu chuyển có nguồn, đích, detail hợp lệ | Xác nhận ghi cặp ledger trong một transaction; tổng tồn toàn kho không đổi | Không đủ tồn, nguồn=đích hoặc phiếu đã khóa → 400 |
| DISPATCH | Phiếu xuất loại Hủy hoặc Trả nhà cung cấp | Form detail đổi theo loại; xác nhận ghi ledger giảm append-only | Không đủ tồn hoặc submit lặp → rollback/replay idempotent |
| CANCEL | Phiếu nháp hoặc đã xác nhận | Nháp hủy không ledger; phiếu đã post chỉ tạo correction theo flow hiện hành, không xóa lịch sử | Không cho sửa trực tiếp phiếu đã khóa |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- model receipt hiện có; bổ sung subtype header/line và trạng thái phiếu cho count/transfer/dispatch, giữ FK ledger chuyên biệt.
- `src/server/inventory/application/inventory-adjustment-service.ts` và `src/server/inventory/application/inventory-operation-service.ts` -- tái sử dụng preview, stale guard, transaction, correction và idempotency; không bypass `post-ledger-entry.ts`.
- `src/app/inventory/receipts/receipt-management.tsx` -- mẫu UI danh sách, popup header/detail, draft edit, confirm/close và table preferences.
- `src/app/inventory/count/count-management.tsx` -- chuyển phần chọn dòng/lý do/preview vào phiếu kiểm kê.
- `src/app/inventory/operations/operation-management.tsx` -- tách Chuyển vị trí khỏi Hủy/Trả và chuyển hai loại sau sang Xuất kho.
- `src/app/components/clinic-shell.tsx`, `src/app/inventory/alerts/*`, `src/app/reports/*` -- notification bell, bỏ submenu Cảnh báo, deep-link báo cáo.
- `tests/inventory/*` -- regression trạng thái phiếu, transaction/idempotency, notification link và không tạo ledger khi hủy nháp.

## Tasks & Acceptance

**Execution:**
- [x] `AGENTS.md` và `deferred-work.md` -- ghi bài học chung: mọi nghiệp vụ có xem/tạo/sửa/hủy dùng phiếu + button popup + code/trạng thái truy vết.
- [x] `prisma/schema.prisma`, migrations và inventory document repositories -- thêm persistence header/detail cho kiểm kê, chuyển kho và xuất kho; giữ ledger append-only.
- [x] `src/app/api/inventory/*` và domain/application services -- thêm list/create/update/cancel/confirm theo subtype, auth/idempotency/transaction.
- [x] `clinic-shell.tsx`, notification component và các workspace inventory -- đổi menu, notification, popup phiếu, detail/pagination/column preferences và theme.
- [x] `tests/inventory/*` -- kiểm thử cross-flow, status lock, cancel draft, retry, rollback, ledger count và notification navigation.

**Acceptance Criteria:**
- Given bác sĩ mở menu Quản lý kho, when xem navigation, then không còn submenu Cảnh báo; notification bell có badge cảnh báo và click tới tab Báo cáo tồn.
- Given bác sĩ bấm Thêm mới ở Kiểm kê/Chuyển kho/Xuất kho, when nhập header và detail, then popup lưu được phiếu nháp có mã tự động và mở lại chỉnh sửa được.
- Given phiếu ở DRAFT, when bác sĩ sửa hoặc hủy, then dữ liệu thay đổi/hủy thành công và không tạo ledger.
- Given phiếu hợp lệ, when bác sĩ xác nhận, then backend revalidate tồn, ghi mutation append-only trong transaction và khóa phiếu.
- Given phiếu đã xác nhận, when người dùng sửa/xóa trực tiếp, then hệ thống từ chối và giữ nguyên lịch sử ledger.
- Given các workspace phiếu, when người dùng tùy chỉnh bảng, then thứ tự/độ rộng cột được lưu và khôi phục nhất quán.

## Implementation Notes

- Đã thêm ba subtype persisted: `InventoryCountDocument`, `InventoryTransferDocument`, `InventoryDispatchDocument`, mỗi subtype có header/detail, mã phiếu, status và API list/create/update/cancel/confirm.
- Các mutation xác nhận dùng transaction Serializable, ledger append-only và helper mutation chung với đường ledger hiện hữu; create/confirm đều có idempotency key. Notification được tính động từ `/api/inventory/alerts`, không tạo bảng notification.
- UI dùng shared document workspace: button `Thêm mới` mở popup, draft edit/cancel, inline detail, pagination, search server-side, kéo thả/resize cột và persistence theo workspace. Form kiểm kê có preview chênh lệch.
- Production write guard vẫn giữ nguyên theo policy migration: AppSheet/Google Sheets là source of truth cho tới khi từng giai đoạn được nghiệm thu.

## Spec Change Log

- 2026-09-20: Human chọn phương án notification tính động từ read-model, không lưu notification history.
- 2026-09-21: Bổ sung create idempotency và chuẩn hóa date/pagination/input validation sau review.

## Review Triage Log

| Finding | Verdict | Evidence / action |
|---|---|---|
| Production write guard chặn production write | False positive | Đây là policy migration đã có trong `AGENTS.md` và các endpoint inventory hiện hữu; không bật write production trước nghiệm thu source-of-truth. |
| Document path bypass `post-ledger-entry` | Fixed | `applyDocumentLedger` dùng lại `postLedgerEntryInTransaction`; relations operation/adjustment được truyền qua helper, không update stock bằng đường riêng. |
| Không có correction endpoint cho document đã post | Deferred | Phiếu mới cố ý khóa sau CONFIRMED; correction API legacy còn tồn tại, UX hợp nhất được ghi vào `deferred-work.md` để không tự quyết semantics phiếu đã post. |
| Operations page mất history/correction workspace | Deferred | Đây là thay đổi UX lớn cần thiết kế correction riêng; không xóa API/ledger legacy, ghi rõ deferred để xử lý trước multi-user/production migration. |
| Search chỉ lọc page hiện tại | Fixed | API nhận `search`, lọc code/reason/medicine và tính lại total; UI gửi query khi bấm Tìm kiếm. |
| Inline count input trước đây cập nhật sai state | Fixed | Inline detail chỉ read-only; chỉnh `actualQty` duy nhất trong popup editor, tránh state hiển thị khác payload. |
| Notification stale sau mutation | Fixed | Bell refresh API khi mở popover và vẫn có retry khi lỗi. |
| Code count+1 collision | Deferred | Clinic hiện một người dùng; unique constraint bảo vệ dữ liệu, sequence/lock chuyên dụng ghi trong deferred trước khi scale concurrency. |
| CLOSED của document mới chưa có transition | Rejected low | Acceptance khóa cả `CONFIRMED/CLOSED`; workflow mới dùng CONFIRMED làm terminal, CLOSED được giữ cho lifecycle receipt hiện hữu. |
| Thiếu nhiều test edge | Fixed / deferred split | Đã có integration cho count/transfer/dispatch, rollback, replay, status lock và create idempotency; browser/fault-injection UI test deferred vì chưa có harness. |
| Count stale-stock chưa có test | Fixed | Thêm test đổi số dư sau khi tạo nháp, xác nhận trả 409, không tạo ledger và không đổi số dư. |
| Supplier return success chưa có test | Fixed | Thêm test `TRA_NHA_CUNG_CAP` hợp lệ, kiểm tra stock decrement, supplierName và replay. |
| Multi-line rollback chưa có test | Fixed | Thêm transfer hai dòng, dòng sau thiếu tồn, xác nhận toàn bộ stock/ledger/document rollback. |
| Transfer/dispatch replay chưa có test | Fixed | Thêm replay assertions cho transfer và cả HUY/TRA_NHA_CUNG_CAP dispatch. |
| Notification navigation chưa có UI test | Deferred | API/deep-link contract đã có trong code; browser/UI harness được ghi trong deferred-work. |
| supplierName không hiển thị | Fixed | Hiển thị supplier trong cột lý do và detail context của dispatch. |
| Modal/row thiếu keyboard affordance | Fixed | Thêm Escape close, focus nút đóng, tabIndex và Enter/Space cho row detail. |
| Load toàn bộ stock options lên browser | Rejected low | Quy mô hiện tại khoảng 100 thuốc, một kho/một người dùng; giữ đơn giản theo scope, deferred nếu dữ liệu tăng lớn. |
| Date regex nhận ngày không tồn tại | Fixed | Zod refine kiểm tra round-trip ngày `yyyy-mm-dd`. |
| Pagination nhận số lẻ/Infinity/overflow | Fixed | Parse safe integer, giới hạn page/pageSize và trả 400 cho input không hợp lệ. |
| Body JSON null gây exception | Fixed | Confirm route chỉ đọc idempotencyKey khi body là object không-null. |
| ID path không phải UUID có thể gây 500 | Fixed | Route validate UUID trước khi gọi Prisma. |
| Retry POST create có thể tạo draft trùng | Fixed | Thêm `createIdempotencyKey/createRequestHash` và unique index cho ba subtype; UI giữ key trong lần retry. |
| Concurrent confirm khác key có thể conflict | Accepted | Transaction Serializable + idempotency/unique constraints; request conflict trả 409, không tạo ledger nửa chừng. |
| Integer overflow ở qty | Fixed by contract | Domain zod giới hạn số nguyên 32-bit, DB check/transaction tiếp tục bảo vệ số dư không âm. |
| Confirm key bị đổi khi click retry | Fixed | UI giữ key theo document trong ref cho tới khi confirm thành công. |
| Browser UTC làm default date lệch ngày Việt Nam | Fixed | UI dùng `Asia/Ho_Chi_Minh`; receipt test boundary cũng chuẩn hóa theo timezone nghiệp vụ. |
| Preview chưa riêng cho transfer/dispatch | Rejected low | Frozen acceptance chỉ yêu cầu preview chênh lệch cho kiểm kê; transfer/dispatch có confirm prompt và backend revalidate transaction. |

## Design Notes

Các subtype chỉ chia sẻ shell UX và document lifecycle; dữ liệu detail khác nhau vẫn có model/command riêng. Ví dụ kiểm kê lưu `actualQty/expectedQty`, chuyển kho lưu `source/destination`, còn xuất kho lưu `source/quantity/type`.

## Verification

**Commands:**
- `npm run db:deploy` -- pass; migration `20260921000020_document_create_idempotency` applied to development PostgreSQL.
- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- pass; 16 test files, 108 tests, PostgreSQL test database thật, 24 migrations.
- `npm run build` -- pass; Next.js production build generated 35 routes including count/transfer/dispatch APIs.
