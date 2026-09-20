---
title: 'Story 2.4 - Quản lý phiếu nhập kho'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '4b675ac02a0b060d929e141ec8788d869e1dfda8'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-3-quan-ly-kho-ke-tang-va-lo-thuoc.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Menu Danh sách thuốc đang chứa cả nhóm vị trí/lô, làm trộn danh mục thuốc với nghiệp vụ nhập kho; menu Quản lý kho chưa có khả năng tạo và xem phiếu nhập.

**Approach:** Tách quản lý vị trí/lô sang Quản lý kho và cung cấp bảng phiếu nhập kho với popup nhập liệu đồng nhất Danh sách thuốc. Một phiếu có mã, vị trí và nhiều dòng detail thuốc; số lô mặc định theo ngày tạo, giá lấy từ danh mục thuốc nhưng vẫn cho chỉnh. Phiếu Nháp được sửa lại; click một dòng sẽ mở detail inline và click lần nữa sẽ đóng; cùng số lô được phép có nhiều hạn dùng khác nhau.

## Boundaries & Constraints

**Always:** Có auth; form hiển thị lỗi ngay trong popup; chỉ thuốc active và vị trí active mới được chọn; phiếu nháp chưa ghi ledger; chỉ phiếu Nháp mới được sửa; action Xác nhận phải tạo lô/ledger/tồn/audit trong một transaction; action Đóng phiếu chỉ khóa phiếu và không ghi tồn; retry không tạo biến động trùng; không sửa/xóa lịch sử ledger; cùng `medicineId + lotNumber` có thể có nhiều `expiredDate`; giao diện dùng pattern toolbar, bảng, popup và grid hiện có.

**Never:** Không cho sửa phiếu sau khi đã đóng; không ghi trực tiếp vào bảng tồn; không xóa nhóm vị trí/lô khỏi hệ thống mà chỉ chuyển khỏi trang Danh sách thuốc.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| CREATE_RECEIPT | Mã phiếu, vị trí, một hoặc nhiều detail hợp lệ | Tạo phiếu DRAFT và hiển thị trong bảng | 400 nếu thiếu dữ liệu |
| DEFAULTS | Chọn thuốc có giá danh mục | Giá mua/bán được điền sẵn và cho chỉnh; số lô là ddMMyyyy | — |
| DUPLICATE_CODE | Mã phiếu đã tồn tại | DB không đổi | 409, lỗi trong popup |
| INVALID_DETAIL | Hạn dùng thiếu/quá khứ, số lượng không dương | DB không đổi | Lỗi nêu trường cần sửa trong popup |
| CONFIRM_RECEIPT | Phiếu DRAFT có detail hợp lệ | Tạo lô, ledger, tồn và chuyển CONFIRMED trong một transaction | Rollback toàn bộ nếu một detail lỗi |
| CLOSE_RECEIPT | Phiếu DRAFT cần khóa không nhập | Chuyển CLOSED, không tạo ledger/tồn | — |
| REPLAY_FINALIZE | Phiếu CONFIRMED/CLOSED được gửi lại đúng action | Trả kết quả cũ, không tạo ledger trùng | Không cho đổi action sau khi khóa |
| EDIT_DRAFT | Phiếu DRAFT được mở thao tác sửa với header/detail mới hợp lệ | Cập nhật phiếu, vẫn DRAFT, chưa tạo ledger | 409 nếu phiếu đã khóa; lỗi trong popup nếu dữ liệu không hợp lệ |
| EXPAND_RECEIPT | Click một dòng phiếu trong bảng | Hiện detail inline của đúng phiếu; click lần hai đóng detail | Không điều hướng, không làm mất bộ lọc/phân trang |
| SAME_LOT_MULTI_EXPIRY | Hai receipt có cùng thuốc và số lô nhưng hạn dùng khác nhau | Mỗi hạn dùng được lưu thành lot variant độc lập và xác nhận được | Không báo lỗi xung đột hạn dùng |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và các migration `20260920000006`–`20260920000009` -- receipt header/detail, metadata, trạng thái và quan hệ Location/Medicine; lot variant theo hạn dùng.
- `src/app/api/inventory/receipts/route.ts` -- GET/POST có auth, validate và tạo phiếu nháp.
- `src/app/inventory/receipts/page.tsx` -- tải vị trí/thuốc và dựng trang Quản lý kho.
- `src/app/inventory/receipts/receipt-management.tsx` -- bảng, popup, nhiều detail và lỗi inline.
- `src/app/inventory/medicine-catalog.tsx` và `src/app/globals.css` -- pattern UI cần tái sử dụng; không thay đổi hành vi danh mục thuốc.

## Tasks & Acceptance

**Execution:**
- [x] `prisma/schema.prisma` + migration -- lưu header/detail phiếu nhập, ngày/ghi chú và trạng thái DRAFT/CLOSED.
- [x] `src/app/api/inventory/receipts/route.ts` + `src/app/api/inventory/receipts/[id]/close/route.ts` -- validate và đóng phiếu có auth.
- [x] `src/server/inventory/application/close-inventory-receipt.ts` + adapters -- tạo lô, ledger, tồn và audit trong transaction, retry idempotent.
- [x] `src/app/inventory/receipts/*` -- bảng phiếu, popup nhiều detail, thao tác đóng phiếu và lỗi inline.
- [x] `tests/inventory/*` và lệnh kiểm tra -- xác nhận rollback, replay và hồi quy stories trước.
- [x] Phiếu Nháp có thao tác sửa qua PATCH; popup dùng lại cho create/edit và phiếu khóa không thể sửa.
- [x] Dòng phiếu hỗ trợ mở/đóng detail inline; detail hiển thị đầy đủ lot, hạn dùng, số lượng và giá.
- [x] Schema và transaction cho phép cùng số lô có nhiều hạn dùng; có test hồi quy cho các lot variant.

**Acceptance Criteria:**
- Given trang Danh sách thuốc, when mở trang, then không còn group Vị trí & Lô thuốc.
- Given trang Quản lý kho, when bấm Thêm mới, then popup có mã phiếu, vị trí và nhiều dòng detail theo style danh mục thuốc.
- Given chọn thuốc, when mở detail, then giá mua/bán lấy từ setup hiện tại và số lô mặc định hôm nay.
- Given lỗi API, when submit, then popup vẫn mở và hiển thị thông báo sửa lỗi.
- Given tạo phiếu hợp lệ, when lưu, then phiếu xuất hiện ở bảng và chưa tạo ledger.
- Given phiếu DRAFT hợp lệ, when đóng phiếu, then tạo lô, ledger, tồn và audit trong một transaction.
- Given phiếu CLOSED được retry, when đóng lại, then không tạo ledger hoặc tồn trùng.
- Given phiếu DRAFT, when bấm sửa và lưu dữ liệu hợp lệ, then header/detail được cập nhật và trạng thái vẫn DRAFT.
- Given phiếu CONFIRMED hoặc CLOSED, when gọi thao tác sửa, then API trả conflict và dữ liệu không đổi.
- Given click một dòng phiếu, when dòng đang đóng, then detail inline hiển thị; when click lại, then detail đóng.
- Given cùng thuốc và số lô nhưng hạn dùng khác nhau, when xác nhận các phiếu, then mỗi hạn dùng được ghi nhận như một lot variant độc lập.

## Implementation Notes

Đã triển khai trên nhánh `feat/inv-001-inventory-ledger`; nhóm vị trí/lô được chuyển khỏi trang danh sách thuốc. Phiếu DRAFT có hai action: `CONFIRM` dùng chung ledger mutation path và audit `INVENTORY_RECEIPT_CONFIRMED`; `CLOSE` chỉ khóa phiếu và audit `INVENTORY_RECEIPT_CLOSED`. Popup dùng chung cho tạo/sửa, chỉ PATCH được phiếu DRAFT; bảng hỗ trợ expand/collapse detail inline. Unique key của lot gồm thuốc, số lô và hạn dùng để cho phép lot variant. Theo cập nhật UI sau nghiệm thu, cột danh sách phiếu hiển thị `Ghi chú`; phần detail thuốc vẫn mở inline khi click dòng.

## Design Notes

Quản lý kho giữ pattern của Danh sách thuốc: nút Thêm mới ngoài bảng, toolbar riêng, bảng chiếm chiều rộng, popup dùng field grid đồng đều và lỗi nằm trong popup.

## Verification

**Commands:**
- `npm run db:generate` -- Prisma Client sinh thành công.
- `npm run db:deploy` -- migration `20260920000009_lot_expiry_variants` áp dụng thành công vào development database.
- `npm run typecheck` -- không có lỗi TypeScript.
- `npm run lint` -- không có lỗi lint.
- `npm test` -- 11 test files, 63 tests pass.
- `npm run build` -- build production pass.

## Review Triage Log

- `false` — finding cho rằng phải giữ `StorageManagement` trong Quản lý kho: yêu cầu nghiệp vụ trước đó đã chốt bỏ group Vị trí & Lô thuốc khỏi cả menu Danh sách thuốc và Quản lý kho.
- `false` — migration đổi `CLOSED` cũ thành `CONFIRMED`: ở phiên bản trước, `CLOSED` là trạng thái đã xác nhận nhập; migration đổi tên semantics để tách action đóng không ghi tồn.
- `patch` — trang Quản lý kho không tự kích hoạt lại các tầng đã ngưng: chỉ tự khởi tạo khi database chưa có bản ghi Location nào.
- `patch` — finalize thiếu hoặc sai action không được mặc định `CONFIRM`; API trả validation 400.
- `patch` — PATCH body lỗi, receipt id không hợp lệ và số lượng/giá vượt giới hạn INT được trả lỗi kiểm soát thay vì 500.
- `patch` — xác nhận lại draft phải kiểm tra hạn dùng vẫn chưa hết tại thời điểm ghi ledger.
- `patch` — form/list bắt lỗi mạng và JSON; popup giữ nguyên để người dùng sửa, đồng thời chặn double-submit.
- `patch` — cấu hình cột chống order trùng và chịu được localStorage bị chặn; test bổ sung rollback khi detail sau lỗi không làm rò rỉ detail trước.
- `patch` — bổ sung kiểm thử GET danh sách, action CLOSE qua HTTP, thiếu action, auth boundary và xác nhận nhiều detail.
- `defer` — allocator mã phiếu chống cạnh tranh đồng thời: phạm vi vận hành hiện tại là một người dùng; UI đã chặn double-submit, sẽ xử lý khi có multi-user.
- `defer` — server-side pagination và test render UI đầy đủ: quy mô hiện tại nhỏ, còn test contract cho logic expand/collapse đã có.
- `false` — finding cho rằng không thể tạo cùng thuốc/số lô với nhiều hạn dùng: backend và unique index đã dùng khóa gồm thuốc + số lô + hạn dùng; picker chỉ chọn một dòng/thuốc trong một thao tác, không chặn các receipt khác nhau.
