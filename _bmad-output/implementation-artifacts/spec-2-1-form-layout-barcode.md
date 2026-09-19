---
title: 'Story 2.1 update - Form nhóm thông tin và mã thuốc'
type: 'feature'
created: '2026-09-20'
status: 'done'
route: 'dispatch'
baseline_commit: 'd7dee11'
review_loop_iteration: 0
context:
  - '/Users/giangvu/Documents/THClinic/AGENTS.md'
  - '/Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-2-1-update-danh-muc-thuoc.md'
  - '/Users/giangvu/Documents/THClinic/design-system/th-clinic/MASTER.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Popup danh mục thuốc hiện chưa phân nhóm nghiệp vụ và chưa có mã thuốc/barcode. Bố cục nhiều trường cần được chuẩn hóa để các dòng/cột thẳng hàng, dễ nhập và dễ đối chiếu.

**Approach:** Bổ sung barcode nhập tay hoặc nhận chuỗi quét từ máy quét, rồi tổ chức form thành ba nhóm: `Thông tin chung`, `Thông tin giá`, `Thông tin kho`. Nhóm thông tin chung xếp mã thuốc, tên, hoạt chất/mô tả, đơn vị cơ sở và đơn vị quy đổi thành ba dòng; bỏ dòng mô tả công thức quy đổi. Dùng grid cố định và responsive để các field cùng hàng có kích thước/điểm bắt đầu nhất quán.

## Boundaries & Constraints

**Always:** Barcode là text có thể nhập tay hoặc nhận keyboard input từ scanner, không bắt buộc nhưng unique khi có giá trị; các field giữ validation hiện tại; nhóm giá chỉ gồm giá mua/giá bán; nhóm kho chỉ gồm ngưỡng tồn; bỏ helper text `1 Hộp = 1 Cái`; layout desktop dùng grid đều cột và mobile thu về một cột không tràn.

**Never:** Không triển khai camera scanning, thư viện scanner hoặc barcode generation; không thay đổi logic FEFO/ledger/lots; không hard-delete thuốc; không làm mất popup, enum đơn vị, quy đổi `Cái = 1`, giá mua bước 1.000 và giá bán cho chỉnh.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|----------------------------|----------------|
| FORM_GROUPS | Mở popup thêm/sửa | Hiển thị đúng 3 nhóm, thứ tự field đúng, không có helper formula | Không có field thừa trong nhóm giá/kho |
| BARCODE_INPUT | Nhập tay hoặc scanner gửi chuỗi vào field mã | Giá trị barcode nằm trong payload create/update | Barcode rỗng theo chính sách đã chốt; text quá dài bị 400 |
| GRID_ALIGNMENT | Desktop/tablet/mobile | Các field cùng grid thẳng hàng; mobile một cột | Không overflow hoặc nhảy cột |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` và `prisma/migrations/` -- thêm cột barcode additive, giữ dữ liệu thuốc/quan hệ hiện tại.
- `src/server/medicine/domain/medicine-command.ts` -- validation barcode và giữ các quy tắc đơn vị/giá hiện có.
- `src/server/medicine/application/medicine-service.ts` -- mở rộng `MedicineRecord`/input.
- `src/server/medicine/adapters/prisma-medicine-repository.ts` -- map barcode và audit create/update.
- `src/app/inventory/medicine-catalog.tsx` -- thêm barcode, group sections, sắp xếp grid ổn định.
- `src/app/globals.css` -- style group header, field rows, responsive alignment.
- `tests/medicine/medicine-catalog.integration.test.ts` -- test barcode và contract dữ liệu.

## Tasks & Acceptance

**Execution:**
- [x] `prisma/schema.prisma` và migration -- thêm barcode theo chính sách đã chốt, không phá dữ liệu hiện có.
- [x] `src/server/medicine/domain/*`, `application/*`, `adapters/*` -- validate/map barcode và giữ contract thuốc hiện tại.
- [x] `src/app/inventory/medicine-catalog.tsx` -- tổ chức popup thành ba nhóm, thêm field mã thuốc, bỏ helper formula.
- [x] `src/app/globals.css` -- bảo đảm grid field thẳng hàng desktop/tablet/mobile.
- [x] `tests/medicine/medicine-catalog.integration.test.ts` -- test barcode và regression suite.

**Acceptance Criteria:**
- Given popup thêm/sửa thuốc, when hiển thị, then có đúng ba nhóm thông tin với thứ tự field đã yêu cầu.
- Given scanner gửi chuỗi keyboard hoặc người dùng nhập tay, when lưu thuốc, then barcode được gửi cùng payload create/update.
- Given form desktop/tablet/mobile, when resize, then field không lệch/overflow và mobile chuyển thành một cột.
- Given người dùng sửa thuốc hiện có, when lưu, then các field đơn vị/quy đổi/giá/ngưỡng và audit hiện tại không bị mất.

## Implementation Notes

Đã thêm `medicines.barcode` dạng nullable unique; barcode có thể nhập tay hoặc nhận chuỗi keyboard từ máy quét. API trả lỗi 400 rõ ràng khi barcode trùng.

Popup được chia thành ba `fieldset` với grid độc lập: thông tin chung 3 dòng, thông tin giá 2 cột và thông tin kho 1 field. Không còn helper text công thức quy đổi/giá bán; mobile chuyển từng group về một cột để tránh lệch hoặc overflow.

Visual system được cập nhật theo screenshot tham chiếu: canvas gần đen, surface/card tối, border mảnh, bo góc lớn, heading tương phản cao và accent xanh giữ vai trò chủ đạo. Theme toggle sáng/tối nằm trên topbar và lưu lựa chọn bằng localStorage.

Verification: `npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm test` (6 files, 35 tests), `npm run build` đều pass. Development/test database đã apply migration barcode; manual browser check xác nhận đúng group, barcode, grid field và cả theme sáng/tối.

## Verification

**Commands:**
- `npm run db:generate && npm run typecheck && npm run lint` -- expected: success.
- `npm test` -- expected: all regression tests pass trên `thclinic_test`.
- `npm run build` -- expected: production build success.

**Manual checks:**
- Mở popup trên trình duyệt, kiểm tra ba group, nhập barcode, resize viewport và xác nhận các field thẳng hàng.
