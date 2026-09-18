# TH Clinic

Codebase Web/SQL đang được xây song song với hệ thống AppSheet hiện tại. Ở giai đoạn này, AppSheet và Google Sheets vẫn là production source of truth; ứng dụng này chỉ dùng cho development và không dual-write dữ liệu production.

## Yêu cầu

- Node.js 24.11 trở lên trong dòng 24 LTS
- Docker Desktop hoặc PostgreSQL 18
- npm

## Khởi động local

```bash
cp .env.example .env
cp .env.test.example .env.test
npm install
docker compose up -d db db-test
npm run db:deploy
npm run db:generate
npm run dev
```

PostgreSQL development lắng nghe ở cổng `5433`; PostgreSQL test riêng lắng nghe ở cổng `5434`. API đầu tiên:

```text
POST /api/inventory/ledger
```

Payload mẫu:

```json
{
  "type": "NHAP",
  "locationId": "UUID",
  "medicineId": "UUID",
  "lotId": "UUID",
  "qtyDelta": 100,
  "idempotencyKey": "receive-20260918-001",
  "performedBy": "developer@example.com"
}
```

`performedBy` hiện được tin cậy từ caller và có thể bị giả mạo. Không expose endpoint này ra production trước khi có authentication/authorization và chính sách bảo vệ dữ liệu nhân viên.

## Kiểm tra

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Test integration dùng PostgreSQL thật và chỉ chạy khi `.env.test` trỏ tới database local tên chính xác `thclinic_test`; guard này chạy trước migration và trước mọi lần reset dữ liệu test. Không dùng URL development hoặc production cho test.

Ledger là append-only; codebase không cung cấp API update/delete ledger. Mọi biến động tồn phải đi qua `postLedgerEntry` để ledger và số dư cùng commit hoặc rollback. Route hiện fail closed khi `NODE_ENV=production`; đây không phải API production cho đến khi có authentication/authorization.
