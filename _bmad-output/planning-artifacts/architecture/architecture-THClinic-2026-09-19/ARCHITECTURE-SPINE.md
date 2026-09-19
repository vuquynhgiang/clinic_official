---
name: TH Clinic Web Platform
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'ports-and-adapters modular monolith'
scope: 'Clinical workflow, print, reminders, revenue and inventory for one small clinic'
status: final
created: '2026-09-19'
updated: '2026-09-19'
sources:
  - '../../../prds/prd-THClinic-2026-09-19/prd.md'
  - '../../../ux-designs/ux-THClinic-2026-09-19/DESIGN.md'
  - '../../../ux-designs/ux-THClinic-2026-09-19/EXPERIENCE.md'
  - '../architecture-inv-001-inventory-ledger/ARCHITECTURE-SPINE.md'
---

# Architecture Spine — TH Clinic Web Platform

## Design Paradigm

Next.js modular monolith dùng ports-and-adapters. Route/server action chỉ là composition boundary; application service điều phối use case; domain giữ invariant; Prisma/PostgreSQL là adapter. Các module giao tiếp qua application ports, không import thẳng database của nhau.

```mermaid
flowchart LR
  UI[Next.js UI / shadcn] --> Route[Route or Server Action]
  Route --> App[Application Use Case]
  App --> Domain[Domain Rules]
  App --> Ports[Repository / Document / Clock Ports]
  Ports --> Adapters[Prisma, Object Storage, Template Renderer]
  Adapters --> DB[(PostgreSQL)]
```

## Inherited Invariants

- `INV-001 AD-1` đến `AD-7` là ràng buộc kế thừa cho mọi capability tồn kho.
- `INVENTORY_LEDGER` append-only; không ghi trực tiếp `STOCK_BY_LOCATION`.
- Mutation tồn, số dư và idempotency nằm trong cùng transaction; retry không tạo ledger trùng.

## Invariants & Rules

### AD-1 — Module ownership and dependency direction

- **Binds:** toàn hệ thống.
- **Prevents:** clinical, revenue và inventory cùng sửa một aggregate theo cách khác nhau.
- **Rule:** module sở hữu aggregate và port của mình; module khác chỉ gọi application use case/port công khai. Prisma chỉ xuất hiện trong adapter.

### AD-2 — Versioned clinical records

- **Binds:** Patient/Visit/Ultrasound/Prescription/Document.
- **Prevents:** sửa phiếu đã chốt làm thay đổi lịch sử hoặc PDF cũ.
- **Rule:** `DRAFT` được sửa; `CONFIRMED` là bất biến. Sửa sau chốt tạo version mới với quan hệ `supersedes`; artifact đã `READY` không bị ghi đè.

### AD-3 — Separate clinical, prescription and dispense state

- **Binds:** FR-8, FR-22–FR-30.
- **Prevents:** sửa hướng dẫn dùng vô tình hoàn tiền hoặc đổi tồn.
- **Rule:** Visit confirmation, prescription confirmation và dispense/return là transition độc lập; side effect doanh thu/kho chỉ phát sinh tại command tương ứng.

### AD-4 — User-initiated print boundary

- **Binds:** FR-10, document rendering.
- **Prevents:** Bot/trigger nền tạo tài liệu ngoài ý muốn hoặc tạo bản trùng.
- **Rule:** `CreatePrintPreview` nhận `visitVersionId`, template version và actor; renderer fill placeholder đã duyệt, trả preview/artifact. Không dùng AppSheet Bot cho V1. Nếu lưu PDF, artifact có `PENDING/READY/FAILED` và idempotency theo version/template.

### AD-5 — Derived reminders, no duplicated operational columns

- **Binds:** FR-32–FR-33.
- **Prevents:** số ngày đến hạn bị stale hoặc sửa tay.
- **Rule:** `daysUntilExpiry = expiryDate - clinicToday`; `reminderDate = revisitDate - 2 days`. Query tính khi đọc theo timezone phòng khám; trạng thái cảnh báo không là source-of-truth.

### AD-6 — Revenue posting follows confirmed versions

- **Binds:** FR-30–FR-31.
- **Prevents:** báo cáo doanh thu đọc dữ liệu nháp hoặc giá hiện tại.
- **Rule:** revenue posting tham chiếu visit/prescription version và snapshot price; điều chỉnh là delta có nguồn, không restate lịch sử âm thầm.

### AD-7 — Authentication and private health data boundary

- **Binds:** FR-1–FR-2, FR-5, NFR-10.
- **Prevents:** tải hồ sơ/ảnh/PDF không xác thực hoặc log lộ dữ liệu nhạy cảm.
- **Rule:** mọi route nghiệp vụ và asset kiểm tra session/authorization; object private; log chỉ dùng ID, action code và correlation metadata.

### AD-8 — One clock and explicit idempotency

- **Binds:** save, confirm, print, dispense, import.
- **Prevents:** lệch ngày nhắc hẹn, double-submit và kết quả khác nhau khi retry.
- **Rule:** application nhận clock/timezone từ clinic context; command có idempotency key và fingerprint; cùng key/cùng payload trả kết quả cũ, khác payload trả conflict.

### AD-9 — Base-unit prescription boundary

- **Binds:** FR-12, FR-22–FR-29, inventory FEFO.
- **Prevents:** prescription dùng quy cách bán lẻ khác nhau làm sai số lượng kho hoặc để clinical module tự chọn ledger.
- **Rule:** mọi số lượng thuốc được quy đổi về đơn vị cơ sở trước khi chốt; FEFO và ledger chỉ nhận đơn vị cơ sở. `prescription` gọi inventory application port để preview/dispense/return; `inventory` không phụ thuộc UI hoặc aggregate clinical.

### AD-10 — Command transaction boundary

- **Binds:** confirm visit, close receiving, count adjustment, dispense, return, import and revenue posting.
- **Prevents:** một command thành công một phần giữa business record, ledger, balance, revenue hoặc idempotency record.
- **Rule:** mỗi command xác định rõ aggregate write set và commit trong một database transaction; inventory ledger, `STOCK_BY_LOCATION`, dispense/return execution và idempotency result phải cùng transaction khi cùng command. Cross-command workflows dùng state/obligation, không dùng distributed transaction.

### AD-11 — Observable execution failure

- **Binds:** additional dispense, return, print and migration commands.
- **Prevents:** retry hoặc lỗi tạm thời làm mất nghĩa vụ hoặc khiến UI báo hoàn tất sai.
- **Rule:** execution có `PENDING`, `PROCESSING`, `FAILED_RETRYABLE`, `FAILED_MANUAL`, `COMPLETED`, `CANCELLED`; chỉ `COMPLETED` tạo side effect nghiệp vụ. Retry cùng key đọc execution gốc; failure giữ nguyên số lượng còn lại và phải có correlation ID.

### AD-12 — Environment and source-of-truth boundary

- **Binds:** release A/B/C, AppSheet migration, private health data and production operations.
- **Prevents:** test/staging ghi nhầm production hoặc Web/AppSheet cùng ghi sau Cutover.
- **Rule:** development/test dùng database riêng; staging/rehearsal dùng bản sao chỉ đọc hoặc dữ liệu đã ẩn danh; production chỉ mở write Web sau Cutover gate. AppSheet/Google Sheets là production source-of-truth trước Cutover; sau Điểm không thể quay lại chỉ Web được ghi. Secrets và private objects không đi vào repo/log.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Stack | Next.js 16, React 19, TypeScript 6, Prisma 7, PostgreSQL; giữ theo brownfield package hiện tại |
| UI | shadcn/ui + Tailwind; tokens từ `design-system/th-clinic/MASTER.md` và dashboard override |
| Modules | `clinical`, `prescription`, `revenue`, `documents`, `reminders`, `inventory`, `migration`, `auth` |
| IDs | UUID/opaque IDs; source AppSheet ID giữ trong migration metadata |
| Dates | UTC storage; clinic timezone cho ngày khám, hạn thuốc, tái khám và báo cáo |
| Errors | Stable `{ error: { code, message } }`; field errors map về form |
| Money | Integer VND; snapshot tại confirmation, không lấy lại giá hiện tại |
| Files | Private object storage; metadata và checksum trong DB; signed access ngắn hạn |
| Testing | Domain/application unit tests; PostgreSQL integration; route/UI flow tests cho critical paths |

| Environments | `development`/`test` database riêng; `staging` rehearsal không ghi production; production migration có backup, checksum, restore drill và cutover ID |

## Structural Seed

```text
src/
  app/(clinic)/dashboard/
  app/(clinic)/patients/
  app/(clinic)/visits/
  app/(clinic)/inventory/
  app/(clinic)/reports/
  app/api/
  server/
    clinical/
    prescription/
    revenue/
    documents/
    reminders/
    inventory/
    migration/
    auth/
  components/ui/                 # shadcn primitives
  components/clinic/              # composed product components
prisma/
tests/
```

## Capability → Architecture Map

| Capability | Owner | Main boundary |
| --- | --- | --- |
| Patient/visit/ultrasound | `clinical` | versioned visit aggregate |
| Prescription/dispense/return | `prescription` + `inventory` | explicit commands, inherited ledger port |
| Print preview/PDF | `documents` | template renderer port + versioned artifact |
| Expiry/revisit reminder | `reminders` | read-model query using clinic clock |
| Revenue/report | `revenue` | posted entries from confirmed versions |
| Migration/cutover | `migration` | manifest, checksum, reconciliation gates |
| Audit/security events | platform boundary owned by `auth` | append-only audit port; sensitive commands emit actor/action/object/correlation metadata |

## Deferred

- Production deployment provider selection and infrastructure topology.
- Template renderer implementation (Google Docs API, HTML/PDF renderer, or other adapter) after a golden-file spike.
- Authentication/session adapter and object-storage provider; Story 1.1 and document/file implementation must prove timeout, private access, signed URL expiry and retention before production hardening.
- Expiry warning acknowledgement persistence beyond the derived 90/60/30 query tiers.
- Multi-user roles/permissions beyond the single doctor V1.
- Full offline mode and external notification channels.
- CI/CD provider, hosting provider và object-storage provider cụ thể; chỉ chốt sau deployment spike và backup/restore drill.
