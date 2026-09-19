---
title: 'Story 2.1 update - Bổ sung quy cách và giá thuốc'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
baseline_commit: 'a9588c9'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-1-quan-ly-danh-muc-thuoc.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/MASTER.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Màn hình danh mục thuốc hiện hiển thị form cố định, đơn vị cơ sở là text tự do và chưa có đơn vị quy đổi/giá mua. Điều này khiến dữ liệu thuốc không nhất quán và thao tác danh mục chưa phù hợp với quy trình phòng khám.

**Approach:** Chuyển thao tác thêm thuốc sang popup, giới hạn đơn vị cơ sở vào `Hộp`, `Cái`, `Vỉ`; bổ sung đơn vị quy đổi, giá mua và giá bán. Giá bán được khởi tạo theo công thức `1.2 × giá mua` nhưng vẫn cho phép chỉnh tay. Bổ sung kéo thả đổi thứ tự cột cho bảng danh mục và ghi nhận đây là quy ước chung cho các bảng dữ liệu sau này.

## Boundaries & Constraints

**Always:** Đơn vị cơ sở chỉ nhận `Hộp`, `Cái`, `Vỉ`; đơn vị quy đổi là số nguyên tối thiểu 1 và bằng 1 cố định khi đơn vị cơ sở là `Cái`; giá mua/giá bán là số nguyên VND không âm, control UI tăng giảm theo bước 1.000; giá bán mặc định khi nhập giá mua là 120% giá mua nhưng người dùng được chỉnh; deactivate vẫn là soft-state change; thứ tự cột lưu theo trình duyệt bằng localStorage và không ảnh hưởng API/database.

**Never:** Không hard-delete thuốc; không thay đổi ledger/lots hoặc triển khai quy cách barcode đầy đủ; không ép giá bán luôn bằng 1.2 giá mua sau khi người dùng đã chỉnh; không thêm bảng cấu hình cột trong database; không làm mất regression auth/app shell.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|----------------------------|----------------|
| CREATE_DEFAULTS | Đơn vị `Hộp`, giá mua 10.000, bỏ trống giá bán/quy đổi | Popup điền quy đổi 1 và giá bán 12.000 | Không ghi DB nếu tên/giá không hợp lệ |
| UNIT_CAI | Đơn vị `Cái` | Quy đổi là 1 và control bị khóa; API cũng cưỡng chế/kiểm tra 1 | Payload quy đổi khác 1 bị từ chối |
| UNIT_ENUM | Payload đơn vị ngoài `Hộp/Cái/Vỉ` | Không tạo/cập nhật | HTTP 400, lỗi field rõ ràng |
| PRICE_STEP | Người dùng tăng/giảm giá | Giá thay đổi theo 1.000 ở UI | API vẫn yêu cầu số nguyên không âm |
| COLUMN_REORDER | Kéo thả tiêu đề cột | Cột đổi vị trí, reload cùng trình duyệt giữ thứ tự | Thứ tự hỏng/thiếu key quay về mặc định |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- thêm enum đơn vị cơ sở, đơn vị quy đổi và giá mua vào aggregate `Medicine`.
- `prisma/migrations/` -- migration additive cho dữ liệu thuốc hiện có, giữ id/quan hệ/lịch sử.
- `src/server/medicine/domain/medicine-command.ts` -- contract enum, validation và quy tắc `Cái => 1`.
- `src/server/medicine/application/medicine-service.ts` -- giữ application boundary hiện tại, không mở rộng sang inventory/FEFO.
- `src/server/medicine/adapters/prisma-medicine-repository.ts` -- map field mới và audit create/update.
- `src/app/api/medicines/route.ts` -- giữ auth guard và HTTP contract hiện tại.
- `src/app/inventory/medicine-catalog.tsx` -- chuyển form inline thành modal, auto-calc giá bán, disable quy đổi cho `Cái`, drag/drop column order.
- `src/app/globals.css` -- style modal, select, drag state và responsive table.
- `AGENTS.md` -- ghi lesson chung: mọi bảng dữ liệu cần hỗ trợ kéo thả/đổi thứ tự cột khi phù hợp.
- `tests/medicine/medicine-catalog.integration.test.ts` -- bổ sung test enum, conversion và purchase/sale price.

## Tasks & Acceptance

**Execution:**
- [x] `prisma/schema.prisma` và migration -- thêm enum `Hộp/Cái/Vỉ`, `conversionUnit`, `purchasePriceVnd`, constraints và default an toàn.
- [x] `src/server/medicine/domain/*`, `application/*`, `adapters/*`, `api/medicines/route.ts` -- cập nhật input/output và validation unit/conversion/giá, giữ audit/auth.
- [x] `src/app/inventory/medicine-catalog.tsx`, `src/app/globals.css` -- popup thêm/sửa, auto-calc giá, disable đúng trạng thái, kéo thả và lưu thứ tự cột.
- [x] `AGENTS.md` -- ghi bài học table-column reorder ở cấp repository.
- [x] `tests/medicine/medicine-catalog.integration.test.ts` và regression suite -- kiểm tra edge cases mới và các story đã done.

**Acceptance Criteria:**
- Given người dùng mở `/inventory`, when click `Thêm mới`, then popup form xuất hiện và form không chiếm layout chính khi chưa thao tác.
- Given đơn vị cơ sở là `Cái`, when nhập/sửa thuốc, then đơn vị quy đổi hiển thị 1, bị khóa và backend không chấp nhận giá trị khác 1.
- Given giá mua 10.000 và giá bán chưa chỉnh, when nhập giá mua, then giá bán tự điền 12.000; when người dùng chỉnh giá bán, then giá bán tùy chỉnh được lưu.
- Given bảng danh mục thuốc, when kéo thả tiêu đề cột, then thứ tự hiển thị thay đổi và được khôi phục sau reload cùng trình duyệt.
- Given payload enum/giá/quy đổi không hợp lệ, when submit, then API trả lỗi 400 và database không đổi.

## Implementation Notes

Đã bổ sung migration `20260920000001_medicine_unit_price_update`: enum Prisma map từ `BOX/PIECE/BLISTER` sang giá trị hiển thị `Hộp/Cái/Vỉ`, cùng `purchase_price_vnd` và `conversion_unit`. Migration chuẩn hóa dữ liệu legacy viết hoa (`HỘP/CÁI/VỈ`) trước khi đổi kiểu để không làm mất dữ liệu.

Popup thêm/sửa dùng giá bán mặc định 120% giá mua, nhưng giữ giá bán chỉnh tay khi update giá mua tiếp theo. Thứ tự cột được validate, kéo thả bằng native HTML drag/drop và lưu trong localStorage; API không phụ thuộc thứ tự cột.

Verification: `npm run typecheck`, `npm run lint`, `npm test` (6 files, 35 tests), `npm run build` đều pass. Development và test database đã apply migration; manual browser check đã xác nhận popup, enum, disabled conversion cho `Cái`, và auto-calc 10.000 → 12.000.

## Review Triage Log

| Finding | Verdict | Evidence / Action |
|---|---|---|
| Migration có thể gặp đơn vị legacy ngoài `HỘP/CÁI/VỈ` | defer | Đúng về mặt kỹ thuật; migration cố ý fail để không tự quy đổi sai dữ liệu. Database hiện tại chỉ có `HỘP`, đã được chuẩn hóa an toàn. Cần BA mapping trước cutover nếu xuất hiện đơn vị khác. |
| Giá bán `step=1000` chặn giá trị 1.2× không tròn nghìn | patch | Đã đổi input giá bán về `step=1`; giá mua vẫn tăng/giảm theo 1.000 đúng yêu cầu. |
| Column order chấp nhận duplicate key | patch | Đã validate `Set` đủ 8 key trước khi dùng localStorage. |
| localStorage có thể throw | patch | Đã bọc ghi preference bằng `try/catch` và hiển thị lỗi. |
| Session/network lỗi làm loading hoặc saving treo | patch | Đã thêm `try/catch/finally`, reset loading khi 401 và thông báo lỗi kết nối. |
| Modal thiếu Escape/focus cơ bản | patch | Đã thêm `autoFocus`, `tabIndex` và đóng bằng Escape. |
| Chưa có component/browser test cho wiring auto-calc/drag-drop | defer | Đã có manual browser check và unit test helper; repository chưa có test harness UI. Cần bổ sung Playwright/component harness trước khi mở rộng nhiều bảng. |
| Chưa có keyboard reorder thay cho drag-drop | defer | Không nằm trong yêu cầu tương tác hiện tại; native drag/drop đã đáp ứng desktop flow. Nên bổ sung khi chuẩn hóa table component dùng chung. |

## Verification

**Commands:**
- `npm run db:generate && npm run typecheck && npm run lint` -- expected: success.
- `npm test` -- expected: all existing and medicine tests pass trên `thclinic_test`.
- `npm run build` -- expected: production build success.

**Manual checks:**
- Đăng nhập, mở `/inventory`, mở popup thêm mới; kiểm tra `Hộp/Vỉ/Cái`, auto-calc, khóa quy đổi, kéo thả cột và reload.
