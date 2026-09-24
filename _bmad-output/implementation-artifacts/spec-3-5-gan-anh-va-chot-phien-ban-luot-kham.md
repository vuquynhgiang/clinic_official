---
title: 'Story 3.5 - Gắn ảnh và chốt phiên bản lượt khám'
type: 'feature'
created: '2026-09-24'
status: 'draft'
route: 'dispatch'
review_loop_iteration: 0
context:
  - /Users/giangvu/Documents/THClinic/AGENTS.md
  - /Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/epic-3-context.md
  - /Users/giangvu/Documents/THClinic/_bmad-output/implementation-artifacts/spec-3-4-kiem-tra-ton-va-de-xuat-fefo-trong-toa-thuoc.md
  - /Users/giangvu/Documents/THClinic/_bmad-output/planning-artifacts/epics.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Lượt khám hiện chỉ là dữ liệu nháp mutable, chưa có ảnh y khoa riêng tư và chưa có thao tác chốt tạo lịch sử bất biến.

**Approach:** Bổ sung luồng đính kèm nhiều ảnh trong popup lượt khám và command chốt nguyên tử để snapshot nội dung khám, patient context, toa, giá trị và ảnh thành version `CONFIRMED`. Sau khi chốt, dữ liệu lịch sử chỉ đọc; chỉnh sửa phải đi qua version kế nhiệm.

## Boundaries & Constraints

**Always:** Ảnh/tệp phải lưu trong private S3-compatible object storage; local/test dùng MinIO trong Docker Compose và chỉ truy cập sau xác thực qua signed access. Metadata có MIME/kích thước/checksum/storage key, tối đa 10 tệp và 15 MB mỗi tệp; credentials chỉ qua environment variables. Chốt phải khóa aggregate Visit + Prescription trong một transaction, hỗ trợ idempotency, ghi audit, không ghi một phần khi lỗi. Version đã chốt và ảnh thuộc version là bất biến. Toa sau chốt chuyển `PENDING_DISPENSE`, chưa ghi `INVENTORY_LEDGER` hoặc tự động phát thuốc. Cả 6 trường lâm sàng đều bắt buộc khi chốt: Lý do khám, Triệu chứng, Dấu hiệu khám, Chẩn đoán, Kết luận và Khuyến nghị. UI giữ dữ liệu khi lỗi, focus lỗi đầu tiên, có trạng thái upload/retry và dùng token sáng/tối hiện có.

**Never:** Không sửa trực tiếp version đã chốt, không ghi ledger/doanh thu phát thuốc trong story này, không dùng AppSheet Bot, không log nội dung y tế hoặc public hóa ảnh, không tạo version kế nhiệm trong Story 3.5; việc tạo version mới thuộc Epic 4.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|-----------------------------|----------------|
| Upload hợp lệ | Visit `DRAFT`, ảnh đúng MIME/kích thước | Lưu metadata + file private, hiển thị preview | Lỗi sát file, cho retry, không mất form |
| Vượt giới hạn | Tệp thứ 11 hoặc >15 MB | Không nhận tệp | Không gọi mutation thành công |
| Chốt thành công | Draft hợp lệ, ảnh đã sẵn sàng | Tạo version tiếp theo, snapshot đầy đủ, Visit `CONFIRMED`, Prescription `PENDING_DISPENSE` | Toast thành công, chuyển read-only |
| Chốt thiếu dữ liệu | Draft thiếu trường bắt buộc/toa không hợp lệ | Không tạo version, không đổi trạng thái | Focus lỗi đầu tiên, giữ dữ liệu |
| Retry chốt | Cùng idempotency key và payload | Trả lại kết quả đã commit, không tạo version/audit trùng | Khác payload với cùng key: conflict |
| Sửa sau chốt | Visit/version `CONFIRMED` | Không cho sửa trực tiếp; yêu cầu tạo version kế nhiệm | Giải thích rõ lịch sử cũ được giữ nguyên |

</frozen-after-approval>

## Code Map

- `prisma/schema.prisma` -- thêm model snapshot version, attachment metadata và request idempotency; giữ `Visit`/`Prescription` làm draft workspace hiện tại.
- `prisma/migrations/` -- migration cho unique version number, supersedes và metadata ảnh; không thay đổi inventory ledger.
- `docker-compose.yml` -- thêm MinIO local/test với volume riêng và không expose bucket public.
- `src/server/clinical/domain/visit-command.ts` -- tái sử dụng validation, bổ sung rule chốt và version command.
- `src/server/clinical/application/visit-service.ts` -- thêm use case confirm/start successor version, giữ boundary application.
- `src/server/clinical/adapters/prisma-visit-repository.ts` -- transaction lock, snapshot patient/toa, update state và audit.
- `src/app/api/clinical/visits/[id]/route.ts` -- giữ GET/PUT draft, không cho PUT trực tiếp confirmed.
- `src/app/api/clinical/visits/[id]/confirm/route.ts` và route ảnh -- HTTP entry points, session/idempotency/error mapping.
- `src/app/visits/visits-workspace.tsx` -- upload preview/remove, confirm dialog, version/read-only/history UI; giữ compact layout, tooltip/accessibility.
- `src/app/globals.css` -- chỉ bổ sung token/component state cần thiết, không hardcode màu phá light/dark.

## Tasks & Acceptance

**Execution:**
- [ ] `prisma/schema.prisma` + migration -- tạo snapshot version, successor relation, attachment metadata/storage status và confirm idempotency -- bảo vệ lịch sử và retry.
- [ ] `src/server/clinical/domain/*` + `application/*` -- triển khai validate và confirm atomic; giữ successor-version command ngoài Story 3.5 -- giữ domain invariant ngoài route.
- [ ] `src/server/clinical/adapters/*` -- implement transaction/row lock, snapshot dòng toa + patient, private S3/MinIO storage adapter và audit -- không side effect inventory.
- [ ] `src/app/api/clinical/visits/*` -- thêm upload/list/remove draft attachment và confirm; không thêm successor-version endpoint -- mọi endpoint yêu cầu session.
- [ ] `src/app/visits/visits-workspace.tsx` + `src/app/globals.css` -- hoàn thiện UI upload/chốt/read-only theo design token -- sau chốt hiển thị hướng dẫn Epic 4 khi muốn sửa.
- [ ] `src/server/**` tests + regression flow -- test validation, idempotency, immutability, private access và login → dashboard → clinic → logout → login -- chặn regression cross-story.

**Acceptance Criteria:**
- Given ảnh hợp lệ ở Visit `DRAFT`, when tải lên, then preview hiển thị và chỉ session hợp lệ mới xem được.
- Given draft đủ điều kiện, when chốt, then đúng một version `CONFIRMED` chứa snapshot Visit, patient, toa, giá trị và ảnh được tạo trong transaction.
- Given lỗi validation/storage/database, when chốt, then không đổi trạng thái, không tạo snapshot/audit một phần và form vẫn giữ dữ liệu.
- Given cùng lệnh chốt được gửi lại, when idempotency key/payload giống nhau, then trả kết quả cũ; payload khác bị conflict.
- Given version đã `CONFIRMED`, when người dùng sửa, then API từ chối sửa trực tiếp, UI hiển thị read-only và hướng dẫn tạo version kế nhiệm ở Epic 4; snapshot cũ và toa cũ vẫn xem được.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Design Notes

Version snapshot phải chứa dữ liệu đủ để đọc/in lại sau khi danh mục thuốc hoặc hồ sơ bệnh nhân thay đổi. Attachment draft chỉ được gắn vào version khi confirm thành công; file orphan phải có trạng thái/dọn dẹp rõ ràng. Object storage phải dùng private bucket và signed access, không được biến thành public static asset.

## Verification

**Commands:**
- `npm run typecheck` -- expected: SUCCESS.
- `npm run lint` -- expected: SUCCESS.
- `npm test` -- expected: PostgreSQL integration tests pass, including idempotency and rollback.
- `npm run build` -- expected: SUCCESS.

**Manual checks:**
- Đăng nhập, mở Phiếu khám, upload nhiều ảnh, thử tệp vượt giới hạn, chốt, tải lại và xác nhận read-only/version history.
- Thử retry chốt, truy cập ảnh khi chưa đăng nhập, sửa trực tiếp version cũ và regression flow Epic 1.
