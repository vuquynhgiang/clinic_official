---
title: 'Chuẩn hóa phiếu kho, notification và nghiệp vụ xuất kho trước nghiệm thu Epic 2'
type: 'feature'
created: '2026-09-20'
status: 'in-progress'
baseline_commit: '59e0e26'
route: 'dispatch'
review_loop_iteration: 0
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
- [ ] `AGENTS.md` và `deferred-work.md` -- ghi bài học chung: mọi nghiệp vụ có xem/tạo/sửa/hủy dùng phiếu + button popup + code/trạng thái truy vết.
- [ ] `prisma/schema.prisma`, migrations và inventory document repositories -- thêm persistence header/detail cho kiểm kê, chuyển kho và xuất kho; giữ ledger append-only.
- [ ] `src/app/api/inventory/*` và domain/application services -- thêm list/create/update/cancel/confirm theo subtype, auth/idempotency/transaction.
- [ ] `clinic-shell.tsx`, notification component và các workspace inventory -- đổi menu, notification, popup phiếu, detail/pagination/column preferences và theme.
- [ ] `tests/inventory/*` -- kiểm thử cross-flow, status lock, cancel draft, retry, rollback, ledger count và notification navigation.

**Acceptance Criteria:**
- Given bác sĩ mở menu Quản lý kho, when xem navigation, then không còn submenu Cảnh báo; notification bell có badge cảnh báo và click tới tab Báo cáo tồn.
- Given bác sĩ bấm Thêm mới ở Kiểm kê/Chuyển kho/Xuất kho, when nhập header và detail, then popup lưu được phiếu nháp có mã tự động và mở lại chỉnh sửa được.
- Given phiếu ở DRAFT, when bác sĩ sửa hoặc hủy, then dữ liệu thay đổi/hủy thành công và không tạo ledger.
- Given phiếu hợp lệ, when bác sĩ xác nhận, then backend revalidate tồn, ghi mutation append-only trong transaction và khóa phiếu.
- Given phiếu đã xác nhận, when người dùng sửa/xóa trực tiếp, then hệ thống từ chối và giữ nguyên lịch sử ledger.
- Given các workspace phiếu, when người dùng tùy chỉnh bảng, then thứ tự/độ rộng cột được lưu và khôi phục nhất quán.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Design Notes

Các subtype chỉ chia sẻ shell UX và document lifecycle; dữ liệu detail khác nhau vẫn có model/command riêng. Ví dụ kiểm kê lưu `actualQty/expectedQty`, chuyển kho lưu `source/destination`, còn xuất kho lưu `source/quantity/type`.

## Verification

**Commands:**
- `npm run typecheck` -- expected: không có lỗi TypeScript.
- `npm run lint` -- expected: không có lỗi lint.
- `npm test` -- expected: inventory integration và regression pass trên PostgreSQL thật.
- `npm run build` -- expected: production build pass.
