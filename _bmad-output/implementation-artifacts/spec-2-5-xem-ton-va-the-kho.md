---
title: 'Story 2.5 - Xem tồn và thẻ kho'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '4b675ac02a0b060d929e141ec8788d869e1dfda8'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-4-phieu-nhap-kho.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Sau khi xác nhận phiếu nhập, bác sĩ cần biết thuốc nào đang còn, thuộc lô nào và nằm ở tầng nào. Hiện hệ thống chưa có màn hình đọc số dư và lịch sử bút toán theo đúng nguồn dữ liệu tồn kho.

**Approach:** Thêm trang `Tồn kho` tại `/inventory/stock` với hai vùng xem: `Tồn hiện tại` và `Thẻ kho`. Tồn hiện tại đọc từ `StockByLocation`; khi chọn một dòng, thẻ kho đọc các bút toán `InventoryLedger` đúng theo thuốc, lô và vị trí đó.

## Boundaries & Constraints

**Always:** Có auth cho mọi API; số dư hiển thị lấy từ `StockByLocation`, không cộng ledger của một trang dữ liệu; lịch sử thẻ kho chỉ đọc từ `InventoryLedger` append-only; bộ lọc và phân trang được xử lý ở server; hiển thị thuốc, số lô, hạn dùng, vị trí, đơn vị cơ sở và số lượng; dữ liệu lịch sử vẫn được xem dù thuốc hoặc vị trí hiện đã inactive; giao diện tái sử dụng shell, toolbar, bảng, kéo thả/đổi độ rộng cột, theme sáng/tối và trạng thái lỗi hiện có.

**Never:** Không tạo endpoint hoặc nút sửa/xóa số dư; không ghi trực tiếp vào `StockByLocation`; không sửa/xóa ledger; không thay đổi schema hoặc luồng xác nhận phiếu nhập nếu không có yêu cầu bắt buộc; không tạo nguồn tồn thứ hai để phục vụ FEFO.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| LIST_STOCK | GET với trang, kích thước trang, tìm kiếm thuốc/lô/vị trí | Trả danh sách số dư theo thuốc + lô + vị trí, tổng số dòng và tổng trang | 400 với query không hợp lệ; 401 nếu chưa đăng nhập |
| ZERO_STOCK | Dòng `StockByLocation` có `qtyOnHand = 0` | Vẫn hiển thị để đối soát lịch sử và không bị hiểu thành không tồn tại | — |
| VIEW_CARD | Chọn một dòng tồn kho | Hiển thị thẻ kho của đúng bộ ba `medicineId + lotId + locationId`, có thời gian, loại biến động, số lượng thay đổi và người thực hiện | 404 nếu bộ ba không tồn tại; không trả lịch sử của lô/vị trí khác |
| FILTER_EMPTY | Bộ lọc không khớp | Trả danh sách rỗng với tổng bằng 0 và empty state có thể xử lý | Không báo lỗi hệ thống |
| INVALID_READ_QUERY | UUID, page hoặc pageSize sai | Không truy vấn dữ liệu | 400, không có mutation |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- nguồn quan hệ và index của `StockByLocation`, `InventoryLedger`, `Medicine`, `Lot`, `Location`; không migration cho story này.
- `src/app/api/inventory/ledger/route.ts` -- chỉ tham khảo boundary/auth của mutation; không mở rộng POST thành read endpoint.
- `src/app/inventory/medicine-catalog.tsx` -- tái sử dụng pattern load, filter, pagination, lỗi mạng và table preferences.
- `src/app/inventory/receipts/receipt-management.tsx` -- tái sử dụng header kéo thả, resize cột, inline panel và theme-safe table behavior.
- `src/app/components/clinic-shell.tsx` -- thêm mục điều hướng `Tồn kho` và active state chính xác, không để route này đồng thời active với `Danh sách thuốc`.
- `src/app/globals.css` -- dùng token và class bảng/toolbar/pagination hiện có; chỉ thêm CSS tối thiểu cho stock/card view nếu cần.
- `tests/inventory/` -- thêm contract/integration test cho API đọc tồn, thẻ kho, auth và query validation.

## Tasks & Acceptance

**Execution:**
- [x] Tạo query/service read-only cho tồn hiện tại và thẻ kho, có filter/pagination server-side và auth.
- [x] Tạo GET API cho stock/card, trả contract ổn định gồm items, page, pageSize, total và totalPages.
- [x] Thêm route `/inventory/stock`, bảng tồn, bộ lọc, empty/error state và panel thẻ kho inline.
- [x] Thêm nav `Tồn kho`, giữ active state đúng giữa Danh sách thuốc, Quản lý kho và Tồn kho.
- [x] Áp dụng table preferences kéo thả/resize cột và theme sáng/tối theo pattern hiện có.
- [x] Viết integration/contract tests cho happy path, bộ ba lọc chính xác, empty, query sai và auth.

**Acceptance Criteria:**
- Given có các dòng `StockByLocation`, when mở Tồn kho, then thấy số dư theo thuốc, lô và tầng với phân trang.
- Given tìm theo tên thuốc, số lô hoặc tầng, when áp dụng bộ lọc, then kết quả và tổng trang chỉ phản ánh các dòng phù hợp.
- Given chọn một dòng tồn, when mở Thẻ kho, then chỉ thấy các ledger cùng thuốc, lô và vị trí; không lấy lịch sử từ nguồn khác.
- Given thuốc/lô/vị trí đã inactive nhưng còn dữ liệu, when xem tồn hoặc thẻ kho, then lịch sử vẫn hiển thị và có trạng thái rõ ràng.
- Given người dùng chưa đăng nhập hoặc query sai, when gọi API, then nhận 401/400 và không có thay đổi database.
- Given người dùng thử sửa số dư trực tiếp, when gọi API nghiệp vụ, then không có mutation endpoint được cung cấp và dữ liệu không đổi.
- Given người dùng kéo/đổi độ rộng cột hoặc chuyển theme, when tải lại vùng xem, then tùy chọn được giữ theo behavior chung của các bảng.

## Implementation Notes

Đã triển khai read-only, không tạo migration và không thay đổi ledger mutation path. Navigation đã gom thành `Quản lý kho` với ba sub-menu `Tồn kho`, `Nhập kho`, `Xuất kho`; `Xuất kho` chỉ là placeholder cho story sau. Bảng tồn hỗ trợ tìm kiếm server-side, phân trang, zero-stock, dữ liệu inactive, mở thẻ kho inline, kéo thả và chỉnh độ rộng cột; submenu mobile được giữ khả dụng và theme sáng/tối dùng token hiện có.

## Design Notes

Màn hình dùng một route với hai tab để giảm điều hướng cho thao tác hằng ngày: tab `Tồn hiện tại` là bảng chính; tab hoặc panel `Thẻ kho` mở từ một dòng đã chọn để giữ ngữ cảnh thuốc/lô/vị trí. Không hiển thị nút hành động làm thay đổi tồn.

## Verification

**Commands:**
- `npm run typecheck` -- pass, không có lỗi TypeScript.
- `npm run lint` -- pass, không có lỗi lint.
- `git diff --check` -- pass, không có whitespace error.
- `npm test` -- pass, 12 test files và 70 tests.
- `npm run build` -- pass, các route `/inventory/stock`, `/inventory/receipts`, `/inventory/dispatch` và API stock được build thành công.

**Manual checks:**
- Đăng nhập, mở Tồn kho, lọc một dòng, mở/đóng thẻ kho inline, đổi thứ tự/độ rộng cột và chuyển theme; xác nhận không có control sửa tồn và các route cũ vẫn hoạt động.

## Review Triage Log

- `patch` — sub-menu Quản lý kho bị ẩn ở breakpoint tablet trong khi mục cha không điều hướng; đã thêm rule responsive để tablet giữ sidebar đầy đủ và mobile hiển thị submenu.
- `patch` — UI thẻ kho chỉ tải trang đầu; đã thêm phân trang Trước/Sau và dùng số dư từ response thẻ kho.
- `patch` — test chưa phủ trang 2 tồn, tìm kiếm theo tên/vị trí/tầng, thẻ kho inactive và phân trang thẻ kho; đã bổ sung integration cases.
- `patch` — query số tầng với chuỗi số quá dài có thể tạo `Infinity`; đã chỉ đưa số an toàn vào predicate Prisma.
- `patch` — preference độ rộng cột có thể là JSON `null`; đã fallback an toàn về object rỗng.
- `patch` — request tìm kiếm tồn cũ có thể ghi đè kết quả mới; đã thêm request sequence guard.
- `false` — finding cho rằng `StorageManagement` bị mất khỏi hệ thống: yêu cầu nghiệp vụ đã chốt bỏ group Vị trí & Lô thuốc khỏi các menu hiện tại; Story 2.5 không tự mở lại một route quản trị ngoài scope.
- `false` — finding về endpoint POST ledger: endpoint mutation đã có auth và thuộc ledger command path; Story 2.5 không thêm mutation trực tiếp cho số dư.
- `defer` — test UI/browser cho expand receipt, popup finalize, persistence localStorage và submenu: repository chưa có UI test harness; API/integration và kiểm tra tĩnh đã pass, sẽ gom vào hạng mục test UI dùng chung.
- `defer` — snapshot transaction cho các truy vấn read list/count và stock/card: quy mô hiện tại một người dùng và story chỉ đọc; sẽ cân nhắc khi có nhu cầu đồng thời hoặc pagination lớn.
- `defer` — hardening allocator mã phiếu, server-side pagination phiếu nhập và validation UUID của receipt: các vấn đề thuộc Story 2.4, không phát sinh từ read-only Story 2.5.
