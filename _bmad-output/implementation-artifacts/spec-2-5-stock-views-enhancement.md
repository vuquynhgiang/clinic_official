---
title: 'Story 2.5 Update - Tồn theo sản phẩm, vị trí và thẻ kho inline'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '53472f3'
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-5-xem-ton-va-the-kho.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Màn hình Tồn kho hiện chỉ hiển thị từng dòng thuốc–lô–vị trí và mở Thẻ kho ở group riêng, chưa phù hợp với hai cách kiểm tra hằng ngày: xem tổng theo sản phẩm hoặc truy ngược tồn theo từng vị trí/hạn dùng.

**Approach:** Thêm hai tab `Tồn theo sản phẩm` và `Tồn theo vị trí`. Tab sản phẩm aggregate tổng `qtyOnHand` theo thuốc trên mọi vị trí/lô, không phân biệt hạn dùng; click dòng mở/đóng Thẻ kho inline của sản phẩm đó. Tab vị trí giữ chi tiết thuốc–lô–hạn dùng và có filter vị trí. Menu `Quản lý kho` có collapse/expand; thẻ kho hiển thị rõ `Nhập (+)`, `Xuất (-)` và tên người thực hiện.

## Boundaries & Constraints

**Always:** Read-only; aggregate sản phẩm lấy từ `StockByLocation`; dữ liệu vị trí không bị mất; Thẻ kho sản phẩm lọc toàn bộ ledger theo `medicineId` và phân trang; tab vị trí hiển thị đúng lô/hạn dùng/vị trí; resolve `performedBy` là UUID sang `DoctorAccount.displayName`, giữ nguyên tên đã lưu nếu không phải UUID; theme, table preferences, responsive và accessibility giữ theo pattern hiện tại.

**Never:** Không ghi trực tiếp tồn; không sửa/xóa ledger; không thay đổi migration hoặc FEFO; không hiển thị Thẻ kho như một group độc lập dưới bảng; không gộp các lô/hạn dùng trong tab vị trí.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| PRODUCT_STOCK | `view=product` | Một dòng/thuốc, tổng `SUM(qtyOnHand)` qua mọi lô/vị trí | 400 query sai; 401 chưa đăng nhập |
| LOCATION_STOCK | `view=location`, tùy chọn `locationId` | Hiển thị thuốc + số lô + hạn dùng + tầng; lọc đúng vị trí | 400 nếu locationId sai |
| PRODUCT_CARD | Click dòng tab sản phẩm lần 1/lần 2 | Mở/đóng inline; ledger của đúng thuốc, có `Nhập (+)`/`Xuất (-)` và tên người thực hiện | 404 nếu thuốc không tồn tại |
| MULTI_LOT | Một thuốc có nhiều lô/hạn dùng | Tab sản phẩm cộng tất cả; tab vị trí vẫn tách từng dòng lô | Không làm mất chi tiết |

</frozen-after-approval>

## Code Map

- `src/app/components/clinic-shell.tsx` -- trạng thái collapse/expand nhóm Quản lý kho.
- `src/app/inventory/stock/page.tsx` và `stock-management.tsx` -- tabs, filter vị trí, aggregate table, inline card và table preferences.
- `src/app/api/inventory/stock/route.ts` và `card/route.ts` -- thêm scope product/location, giữ backward compatibility cho query card cũ.
- `src/server/inventory/domain/inventory-stock-command.ts` -- parse scope và filter.
- `src/server/inventory/application/inventory-stock-service.ts` -- read contracts.
- `src/server/inventory/adapters/prisma-inventory-stock-repository.ts` -- aggregate StockByLocation, query ledger theo thuốc và resolve tên actor.
- `tests/inventory/inventory-stock-route.integration.test.ts` -- test aggregate, location filter, inline-card contract, type và performer name.

## Tasks & Acceptance

**Execution:**
- [x] Thêm scope product/location và location filter vào read API/service/repository.
- [x] Thêm product aggregate và product card ledger, trả type signed và performer display name.
- [x] Thêm tabs, filter vị trí, inline expand/collapse Thẻ kho chỉ ở tab sản phẩm.
- [x] Thêm collapse/expand Quản lý kho, không phá navigation responsive.
- [x] Bổ sung integration tests và hồi quy các API cũ.

**Acceptance Criteria:**
- Given một thuốc có nhiều vị trí/lô, when mở Tồn theo sản phẩm, then chỉ có một dòng thuốc với tổng tồn của mọi vị trí/lô.
- Given tab Tồn theo vị trí, when chọn một tầng, then chỉ thấy các thuốc, số lô và hạn dùng tại tầng đó.
- Given tab sản phẩm, when click cùng một dòng lần lượt hai lần, then Thẻ kho inline mở rồi đóng.
- Given ledger NHAP/XUAT, when xem thẻ kho, then hiển thị `Nhập (+)`/`Xuất (-)` và số lượng có dấu đúng.
- Given `performedBy` là doctor id, when xem thẻ kho, then cột Người thực hiện hiển thị `displayName`, không hiển thị UUID.

## Implementation Notes

Đã triển khai trên baseline `53472f3`; không tạo migration và không thay đổi mutation path. Ba bảng tồn, vị trí và thẻ kho dùng chung pattern kéo-thả/điều chỉnh độ rộng cột; thẻ kho chỉ đọc ledger append-only.

## Verification

**Commands:**
- `npm run typecheck` -- pass.
- `npm run lint` -- pass.
- `npm test` -- 12 test files, 73 tests pass.
- `npm run build` -- pass.

## Review Triage Log

- Verification: pass; không có finding cần sửa trước khi bàn giao.
- Regression scope: API cũ với bộ ba `medicineId`/`lotId`/`locationId` vẫn hoạt động; API mới product/location đã có test tích hợp.
