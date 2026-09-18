---
name: 'INV-001 Inventory Ledger'
type: architecture-spine
purpose: build-substrate
altitude: epic
paradigm: 'ports-and-adapters modular monolith'
scope: 'Ghi ledger và duy trì tồn theo vị trí, thuốc, lô trong môi trường development'
status: final
created: '2026-09-18'
updated: '2026-09-18'
binds: [CAP-1, CAP-2, CAP-3, CAP-4]
sources:
  - '../../../specs/spec-inv-001-inventory-ledger/SPEC.md'
companions:
  - '../../../specs/spec-inv-001-inventory-ledger/domain-rules.md'
---

# Architecture Spine — INV-001 Inventory Ledger

## Design Paradigm

Ports-and-adapters trong một Next.js modular monolith. HTTP route chỉ chuyển input đã parse vào application service; domain quyết định invariant; Prisma/PostgreSQL là adapter lưu trữ.

```mermaid
flowchart LR
  Route[HTTP Route] --> Validation[Zod Input Boundary]
  Validation --> Service[postLedgerEntry Application Service]
  Service --> Port[Inventory Repository Port]
  Adapter[Prisma Repository Adapter] --> Port
  Adapter --> DB[(PostgreSQL)]
```

## Invariants & Rules

### AD-1 — Dependency direction

- **Binds:** CAP-1, CAP-2, CAP-3, CAP-4
- **Prevents:** Route, ORM và business rule phụ thuộc vòng hoặc bị trộn thành một lớp.
- **Rule:** `app/api` là composition root mỏng nên được import application port và concrete adapter để wiring; business rule vẫn nằm trong application/domain, application chỉ phụ thuộc domain và repository interface, và chỉ adapter/DB factory được import Prisma client.

### AD-2 — Single mutation path

- **Binds:** CAP-1, CAP-2
- **Prevents:** Số dư bị sửa trực tiếp và lệch khỏi ledger.
- **Rule:** Mọi biến động tồn phải gọi `postLedgerEntry`; không module nào khác được create/update `StockByLocation` hoặc create `InventoryLedger`.

### AD-3 — Serializable atomic write

- **Binds:** CAP-2, CAP-3
- **Prevents:** Lost update, oversell và ledger tồn tại khi số dư cập nhật thất bại.
- **Rule:** Kiểm tra idempotency, ghi ledger và đổi số dư chạy trong một PostgreSQL transaction mức `Serializable`; serialization conflict được retry tối đa ba lần, còn số dư âm rollback toàn bộ.

### AD-4 — Idempotency owns replay semantics

- **Binds:** CAP-4
- **Prevents:** Retry tạo biến động kép hoặc một key được tái sử dụng cho payload khác.
- **Rule:** `idempotencyKey` có unique constraint và lưu `requestHash`; cùng key/cùng hash trả ledger cũ, cùng key/khác hash trả `IDEMPOTENCY_CONFLICT`.

### AD-5 — Stable error contract

- **Binds:** CAP-3, CAP-4
- **Prevents:** Client phụ thuộc message tự do hoặc lỗi database bị lộ.
- **Rule:** Boundary chỉ trả `{ error: { code, message } }` với code `VALIDATION_ERROR`, `INSUFFICIENT_STOCK`, `IDEMPOTENCY_CONFLICT` hoặc `INTERNAL_ERROR`; database detail chỉ ghi server-side.

### AD-6 — Ledger immutability

- **Binds:** CAP-1
- **Prevents:** Mất audit trail do sửa hoặc xóa lịch sử.
- **Rule:** Không tạo update/delete API hay repository method cho ledger; correction tương lai là compensating entry mới.

### AD-7 — Database-enforced inventory invariants

- **Binds:** CAP-1, CAP-2, CAP-3
- **Prevents:** Adapter khác nhau ghi cặp lô–thuốc sai, tạo hai số dư cho cùng khóa hoặc bypass quy tắc dấu và tồn không âm.
- **Rule:** Database bắt buộc unique `(location_id, medicine_id, lot_id)`, `qty_on_hand >= 0`, `qty_delta != 0`, `NHAP > 0`, `XUAT < 0`; application phải xác nhận `lot.medicine_id = medicine_id` trước mutation.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming | Prisma model PascalCase; database table/column snake_case; TypeScript field camelCase |
| IDs | UUID do database sinh; location business code là dữ liệu, không dùng thay primary key |
| Quantities | Số nguyên theo `unit_base`; không dùng floating point |
| Dates | Lưu UTC `timestamptz`; serialize ISO 8601 |
| Errors | `VALIDATION_ERROR`→400; `INSUFFICIENT_STOCK` và `IDEMPOTENCY_CONFLICT`→409; lỗi khác→500 |
| Actor | `performedBy` là opaque string từ trusted caller trong development; auth bị deferred |
| Idempotency fingerprint | SHA-256 của các field đã validate theo đúng thứ tự: `type`, `locationId`, `medicineId`, `lotId`, `qtyDelta`, `performedBy` |
| Logging | Chỉ log ID, error code và correlation metadata; không log toàn bộ request hoặc database detail ra client |

## Stack

| Name | Version |
| --- | --- |
| Node.js | 24.11.0 |
| TypeScript | 6.0.3 |
| Next.js | 16.3.5 |
| React | 19.3.0 |
| Prisma ORM / Client | 7.10.0 |
| PostgreSQL | 18.6 |
| Zod | 4.6.5 |
| Vitest | 5.0.1 |

## Structural Seed

```text
src/
  app/api/inventory/ledger/route.ts
  server/db/prisma.ts
  server/inventory/domain/
  server/inventory/application/post-ledger-entry.ts
  server/inventory/adapters/prisma-inventory-repository.ts
prisma/
  schema.prisma
tests/
  inventory/
```

```mermaid
erDiagram
  MEDICINE ||--o{ LOT : has
  LOCATION ||--o{ STOCK_BY_LOCATION : contains
  MEDICINE ||--o{ STOCK_BY_LOCATION : balances
  LOT ||--o{ STOCK_BY_LOCATION : balances
  LOCATION ||--o{ INVENTORY_LEDGER : records
  MEDICINE ||--o{ INVENTORY_LEDGER : records
  LOT ||--o{ INVENTORY_LEDGER : records
```

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| CAP-1 ledger append | application service + Prisma adapter | AD-1, AD-2, AD-6, AD-7 |
| CAP-2 balance mutation | Prisma adapter transaction | AD-2, AD-3, AD-7 |
| CAP-3 negative-stock guard | domain + Prisma adapter transaction | AD-3, AD-5, AD-7 |
| CAP-4 retry safety | application service + unique constraint | AD-3, AD-4, AD-5 |

## Deferred

- Authentication/authorization: quyết định trước khi kết nối người dùng thật; INV-001 chỉ nhận actor từ trusted development caller.
- Production deployment, provider, backup và observability: quyết định trước migration; slice này chỉ có local PostgreSQL.
- Receiving, FEFO allocation và prescription integration: các epic sau kế thừa invariant của AD-2 đến AD-6.
- Compensating entry workflow: thiết kế khi có use case điều chỉnh tồn; không làm yếu tính append-only.
