---
title: 'Story 2.8 - Cảnh báo hạn dùng, tồn thấp và báo cáo tồn'
type: 'feature'
created: '2026-09-20'
status: 'done'
baseline_commit: '524e252a89baa344b7cef7dff71110e7f24d4c94'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-6-kiem-ke-dieu-chinh-ton.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/ux-designs/ux-THClinic-2026-09-19/DESIGN.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Bác sĩ cần nhìn thấy thuốc/lô sắp hết hạn, thuốc dưới ngưỡng tồn và xuất được báo cáo tồn đáng tin cậy để xử lý kịp thời. Hiện hệ thống đã có số dư theo thuốc/lô/vị trí nhưng chưa có read model cảnh báo hoặc workspace báo cáo tồn.

**Approach:** Xây lớp query read-only tính cảnh báo từ số dư hiện tại, hạn dùng và cấu hình thuốc theo ngày phòng khám `Asia/Ho_Chi_Minh`; thêm workspace cảnh báo/báo cáo với filter, drill-down về tồn/thẻ kho và export khớp dữ liệu đang hiển thị.

## Boundaries & Constraints

**Always:** Tính `days_until_expiry = expiry_date - clinic_date`; lô có tồn `> 0` mới tạo cảnh báo hạn; một lô chỉ thuộc mức nghiêm trọng nhất (quá hạn, hôm nay, ≤30, ≤60, ≤90 ngày); tồn thấp tính tổng theo thuốc trên mọi lô/vị trí và so với `Medicine.reorderThreshold`; số liệu báo cáo phải truy ngược được về `StockByLocation`/`InventoryLedger`; query không tạo mutation tồn kho; text trạng thái phải rõ, không chỉ dùng màu; filter, thời điểm tạo và tổng phải được ghi trong file export.

**Never:** Không lưu số ngày đến hạn như source of truth; không tạo bảng snapshot tồn hoặc ledger mới cho cảnh báo; không tự động gửi email/Zalo; không đưa logic FEFO hoặc Dashboard tổng hợp của Epic 5 vào story này; không ghi production.

**Decisions:** Acknowledge được lưu theo cặp `lot + mức cảnh báo` của doctor hiện tại; khi mức cảnh báo nghiêm trọng hơn thì hiển thị lại. Báo cáo export dùng CSV UTF-8 có BOM. Filter báo cáo có ô nhập/quét mã vị trí `LOC:<id>`, chỉ mở vị trí active hợp lệ và từ chối mã không hợp lệ.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| EXPIRY_ALERTS | Lô còn tồn, hạn quá hạn/hôm nay/≤30/≤60/≤90 | Mỗi lô xuất hiện một dòng với `daysUntilExpiry`, mức text và thứ tự nghiêm trọng trước | Hạn null không tạo cảnh báo; lỗi query trả retryable error |
| LOW_STOCK | Nhiều lô/vị trí cùng thuốc | Tổng tồn theo thuốc so với ngưỡng, không nhân bản cảnh báo theo từng vị trí | Ngưỡng 0 không cảnh báo; không tính thuốc inactive vào selector mới |
| STOCK_REPORT | Filter thuốc/lô/vị trí/trạng thái/khoảng thời gian phù hợp | Màn hình và file export có cùng dòng, tổng, điều kiện lọc và thời điểm tạo | Filter không hợp lệ trả 400; không tải file khi query lỗi |
| EMPTY_OR_ZERO | Không có lô cảnh báo hoặc dòng tồn | Empty state có hướng dẫn; dòng tồn 0 không hiện cảnh báo hạn | Không coi empty là lỗi |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- reuse `Medicine.reorderThreshold`, `Lot.expiredDate`, `StockByLocation`; thêm acknowledgement model keyed by doctor/lot/severity.
- `src/server/inventory/adapters/prisma-inventory-stock-repository.ts` -- nguồn query tồn theo thuốc/lô/vị trí và thẻ kho; không bypass ledger/stock transaction.
- `src/server/inventory/application/inventory-stock-service.ts` và `src/server/inventory/domain/inventory-stock-command.ts` -- contract filter/pagination cần mở rộng hoặc reuse cho report.
- `src/app/api/inventory/stock/route.ts`, `src/app/api/inventory/stock/card/route.ts` -- pattern auth/serialization read-only; thêm API alerts/report theo cùng guard.
- `src/app/inventory/stock/stock-management.tsx` -- tái sử dụng table density, filter, pagination, kéo thả cột, resize và inline stock card.
- `src/app/reports/page.tsx` -- placeholder hiện tại; trở thành entry cho báo cáo tồn nếu không xung đột với report doanh thu tương lai.
- `src/app/components/clinic-shell.tsx` -- giữ menu shell, thêm submenu/route nếu cần; không đổi pattern compact đã chốt.
- `tests/inventory/*` -- integration test timezone, severity, zero stock, aggregate, filter/export và regression các operation trước.

## Tasks & Acceptance

**Execution:**
- [x] Chốt và triển khai clinic-date/severity calculator cùng query service read-only.
- [x] Thêm API cảnh báo, acknowledge, báo cáo tồn, filter, serialization và CSV export UTF-8 BOM.
- [x] Xây workspace UI compact cho cảnh báo và báo cáo; link tới tồn/thẻ kho; giữ light/dark, reorder/resize cột.
- [x] Thêm model/API/test acknowledge theo doctor/lot/severity và parser filter scan vị trí `LOC:<id>`.
- [x] Bổ sung integration/database tests và hồi quy toàn bộ inventory suite.

**Acceptance Criteria:**
- Given tồn và hạn dùng hợp lệ, when mở cảnh báo, then mỗi lô còn tồn được xếp đúng một mức nghiêm trọng và hiển thị số ngày theo timezone phòng khám.
- Given thuốc có nhiều lô/vị trí, when xem tồn thấp, then tổng theo thuốc được tính một lần và so sánh đúng ngưỡng cấu hình.
- Given filter báo cáo, when xem và export, then bảng và file có cùng dữ liệu, tổng, điều kiện lọc và thời điểm tạo.
- Given một dòng cảnh báo/tồn, when bác sĩ mở chi tiết, then có thể truy về tồn theo lô/vị trí và thẻ kho/ledger tương ứng.
- Given story trước đã có mutation ledger, when chạy regression, then Story 2.8 không làm thay đổi số dư hoặc tạo ledger mới.

## Implementation Notes

- Read model cảnh báo và báo cáo chỉ đọc từ `StockByLocation`/`Lot`/`Medicine`; acknowledgement là bảng trạng thái theo doctor + lot + severity, không ghi ledger.
- Báo cáo chuẩn hóa ngày theo `Asia/Ho_Chi_Minh`, tự hạ page vượt quá tổng trang về trang cuối hợp lệ; export CSV truy vấn đủ các trang và thêm UTF-8 BOM cùng metadata filter/tổng/thời điểm tạo.
- Deep-link từ cảnh báo/báo cáo truyền đủ `medicineId`, `lotId`, `locationId` để mở đúng dòng tồn và thẻ kho inline; không dựa vào tìm kiếm tên thuốc có thể trùng.
- Các bảng Story 2.8 giữ cùng pattern đã chốt: compact workspace, light/dark theme, text + semantic badge, kéo thả cột và resize có clamp/persistence.

## Spec Change Log

## Review Triage Log

| Finding | Verdict | Evidence / action |
|---|---|---|
| Filter `ACTIVE` chưa phản ánh status được tính | patch | Lọc sau khi tính status, bao gồm đúng các trạng thái nghiệp vụ. |
| Tồn thấp phải tính tổng theo thuốc trên mọi lô/vị trí | patch | `groupBy medicineId` toàn bộ stock và so với `reorderThreshold` trước khi gán status từng dòng. |
| Thiếu status/text cho lô quá hạn | patch | Thêm `EXPIRED` ở domain, repository và UI với badge text “Quá hạn”. |
| Ngày không tồn tại và ranh giới ngày dùng UTC | patch | Parser kiểm tra lịch Gregorian; from/to dùng biên ngày clinic UTC+7; UI format theo timezone phòng khám. |
| Acknowledge được severity không hiện tại, lô không còn tồn hoặc dữ liệu không phải cảnh báo | patch | POST kiểm tra lot tồn dương, severity hiện tại và từ chối mismatch; test auth/invalid severity/doctor isolation. |
| CSV có nguy cơ formula injection hoặc chỉ xuất một phần dữ liệu | patch | Escape giá trị bắt đầu bằng `=`, `+`, `-`, `@`; route lặp đủ các trang với page size 100000; thêm BOM và test metadata/row parity. |
| Export bằng link trực tiếp không hiển thị lỗi | patch | UI chuyển sang `fetch`, kiểm tra response, hiển thị lỗi và chỉ tải blob khi thành công. |
| SSR alerts/reports lỗi thì không có retry | patch | Page chuyển sang empty/error state có nút “Thử lại”. |
| Deep-link chỉ search rộng, dễ mở nhầm khi trùng tên/lô | patch | Truyền exact medicine/lot/location IDs và tự mở đúng inline card; test API report exact filters. |
| Page vượt tổng trang, duplicate column order, width/payload không hợp lệ, thiếu React key | patch | Clamp page về trang cuối; validate order là permutation; clamp width, validate drag payload và bổ sung `Fragment` keys. |
| Deep-link search malformed quá 200 ký tự có thể làm server page lỗi | patch | Page bỏ qua giá trị search vượt giới hạn trước khi gọi parser; API vẫn từ chối input không hợp lệ bằng 400. |
| Query in-memory có thể không scale khi dữ liệu lớn | rejected-low | Phạm vi đã chốt là 1 bác sĩ, khoảng 100 thuốc và 1 kho; SQL read-model refactor là scope hiệu năng riêng, chưa tạo lợi ích quan sát được ở quy mô hiện tại. |
| Keyboard resize/reorder và browser smoke test | deferred | Repository chưa có UI/browser test harness; ghi nhận tại `deferred-work.md` để bổ sung cùng component table dùng chung. |

## Design Notes

- Mức cảnh báo được biểu diễn bằng text + badge có semantic class; thứ tự mặc định là quá hạn, hôm nay, ≤30, ≤60, ≤90 rồi mới tới tồn thấp.
- Dashboard hiện tại chỉ là placeholder; Story 2.8 cung cấp workspace dữ liệu, còn card tổng hợp Dashboard giữ ở Epic 5 theo planning artifact.

## Verification

**Commands:**
- `npm run typecheck` -- expected: không có lỗi TypeScript.
- `npm run lint` -- expected: không có lỗi lint.
- `npm test` -- expected: toàn bộ integration/database tests PostgreSQL pass.
- `npm run build` -- expected: production build pass.

**Actual:** `npm run typecheck` pass; `npm run lint` pass; `npm test` pass (15 test files, 99 tests, PostgreSQL `thclinic_test`); `npm run build` pass (32 routes).
