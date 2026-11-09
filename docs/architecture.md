# Kiến trúc

## Stack

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node.js | 24.11.x (`.nvmrc`) | `package.json` giới hạn `>=24.11.0 <25` |
| Next.js | 16.3 (App Router) | Route handler chạy `runtime = "nodejs"`. Next 16 có thay đổi API; khi cần, đọc `node_modules/next/dist/docs/` |
| React | 19.3 | |
| Prisma | 7.10, dùng `@prisma/adapter-pg` | Client được generate vào `src/generated/prisma` |
| PostgreSQL | 18 (Docker `postgres:18.6-alpine`) | |
| Zod | 4 | Validate mọi input ở tầng domain |
| Vitest | 5 | Test integration chạy trên PostgreSQL thật |

## Cấu trúc thư mục

```text
prisma/
  schema.prisma            Mô hình dữ liệu
  migrations/              Migration SQL (có trigger, CHECK và seed mà schema không thể hiện)
scripts/
  assert-test-database.mjs Chặn chạy test trên DB không phải thclinic_test local
  create-doctor.mjs        Tạo/cập nhật tài khoản bác sĩ (npm run auth:seed)
src/
  app/                     Next.js App Router
    api/                   HTTP route handler (xem api.md)
    components/            Shell, điều hướng, chuông cảnh báo
    inventory/, patients/, visits/, reports/, ...   Các trang UI
  server/                  Logic backend, chia theo bounded context
    auth/                  Đăng nhập, session, đổi mật khẩu
    clinical/              Bệnh nhân, lượt khám, toa thuốc
    inventory/             Ledger, phiếu kho, tồn, FEFO, cảnh báo, báo cáo
    medicine/              Danh mục thuốc và quy cách
    db/prisma.ts           Singleton PrismaClient
  shared/
    clinic-date.ts         Helper ngày giờ dùng chung cho server và client
tests/                     Vitest (unit và integration)
_bmad-output/              Artifact BMAD: planning, spec, review
```

## Phân lớp

Mỗi context trong `src/server/<context>/` chia thành ba lớp:

```text
domain/        Schema Zod, kiểu dữ liệu, lỗi nghiệp vụ, hàm thuần (fingerprint, tính toán)
application/   Use case: parse input → gọi repository → retry transaction. Chỉ phụ thuộc interface repository.
adapters/      Cài đặt repository bằng Prisma; mở transaction, khóa, ghi audit
```

Luồng một request ghi dữ liệu:

```text
route.ts (src/app/api/...)
  ├─ getCurrentDoctor()             → 401 nếu không có session
  ├─ chặn production nếu endpoint chưa được phép
  ├─ parse JSON                     → 400 VALIDATION_ERROR
  ├─ application service            → parse bằng Zod, tính request hash, retry
  │    └─ Prisma repository         → $transaction { kiểm tra idempotency → validate tham chiếu → ghi → audit }
  └─ map lỗi domain → HTTP status   → lỗi chưa biết trả 500 INTERNAL_ERROR và log tên lỗi
```

Route handler **không chứa nghiệp vụ**, trừ vài chỗ cũ: phiếu nhập kho vẫn kiểm tra vị trí và thuốc ngay trong route.

## Transaction và mức cô lập

| Thao tác | Mức cô lập | Lý do |
|---|---|---|
| Ghi ledger, xác nhận phiếu, điều chỉnh, operation, sửa/hủy phiếu nháp | Serializable | Đọc số dư rồi ghi; cần chống race giữa các giao dịch kho |
| Tạo phiếu (nhập, kiểm kê, chuyển kho, xuất kho) | Read Committed | Cấp mã bằng `INSERT ... ON CONFLICT DO UPDATE` trên dòng sequence. Ở Read Committed các request tạo đồng thời xếp hàng chờ khóa dòng thay vì lỗi serialization. Tạo phiếu không ghi tồn. |
| Lượt khám, toa thuốc | Mặc định (Read Committed) | Toa thuốc khóa bằng `SELECT ... FOR UPDATE` trên cả prescription và visit |

Số dư không bao giờ âm vì câu lệnh cập nhật có điều kiện:

```sql
UPDATE stock_by_location SET qty_on_hand = qty_on_hand + $delta
WHERE location_id = $l AND medicine_id = $m AND lot_id = $lot AND qty_on_hand + $delta >= 0
RETURNING id
```

Không có dòng nào được trả về nghĩa là `INSUFFICIENT_STOCK`. Ngoài ra database còn có CHECK chặn tồn âm.

## Retry

`src/server/inventory/application/post-ledger-entry.ts` cung cấp:

- `isRetryableTransactionError(error)`: nhận `P2034` (serialization), `P2002` (unique, do race khi insert) và `P2010` khi driver adapter pg báo `TransactionWriteConflict` hoặc `40001`.
- `withTransactionRetry(run, attempts = 3)`: chạy lại tối đa 3 lần với lỗi retry được; lỗi nghiệp vụ ném ra ngay.

Retry chỉ an toàn vì mọi thao tác ghi đều idempotent. Ở lần chạy lại, transaction thấy bản ghi đã tồn tại và trả về kết quả cũ.

## Idempotency

| Nghiệp vụ | Nguồn key | Nơi lưu | Replay | Key trùng, payload khác |
|---|---|---|---|---|
| Ghi ledger đơn lẻ | `idempotencyKey` trong body | `inventory_ledger.idempotency_key` | 200 | 409 `IDEMPOTENCY_CONFLICT` |
| Operation (chuyển/hủy/trả NCC/correction) | `idempotencyKey` trong body | `inventory_operation_requests` | 200 | 409 |
| Tạo phiếu nhập/kiểm kê/chuyển/xuất | Header `Idempotency-Key`; nếu thiếu, server sinh UUID | Cột `create_idempotency_key` của phiếu | 200 | 409 |
| Xác nhận phiếu kiểm kê/chuyển/xuất | `idempotencyKey` trong body hoặc header `Idempotency-Key` (bắt buộc) | `confirm_idempotency_key` | 200 | 409 |
| Xác nhận/đóng phiếu nhập | Id phiếu (khóa ledger `receipt:<id>:line:<lineId>`) | Trạng thái phiếu và ledger | 200 | 409 nếu hành động khác trạng thái |
| Tạo bệnh nhân, tạo lượt khám | Header `Idempotency-Key` (bắt buộc) | `patient_create_requests`, `visit_create_requests` | Trả bản ghi cũ | 409 `CONFLICT` |

Request hash là SHA-256 của payload đã chuẩn hóa, cộng thêm người thực hiện ở một số nghiệp vụ. Hash giúp phân biệt "gửi lại đúng request" với "dùng lại key cho request khác".

## Xác thực và phiên làm việc

- Tài khoản nằm trong `doctor_accounts`. Mật khẩu hash bằng scrypt (N=16384, r=8, p=1), định dạng `scrypt$N$r$p$salt$key`, so sánh bằng `timingSafeEqual`.
- Đăng nhập tạo token ngẫu nhiên 32 byte. Database chỉ lưu SHA-256 của token (`auth_sessions.token_hash`).
- Cookie `thclinic_session` có `HttpOnly`, `SameSite=Lax`, `Max-Age=1800`, và thêm `Secure` ở production.
- Hết hạn khi không hoạt động 30 phút (sliding): mỗi request hợp lệ đẩy `expires_at` thêm 30 phút.
- Đổi mật khẩu thu hồi mọi session khác của tài khoản.
- **Không có middleware.** Mỗi route handler và mỗi trang server tự gọi `getCurrentDoctor()` (`src/server/auth/application/session-guard.ts`). Khi thêm route mới phải tự kiểm tra session.
- Đăng nhập, đăng xuất, đổi mật khẩu và mọi thao tác nghiệp vụ đều ghi `audit_events`.

Hiện chưa có phân quyền theo vai trò: mọi tài khoản đăng nhập đều có cùng quyền.

## Frontend

- App Router, với shell dùng chung ở `src/app/components/clinic-shell.tsx`. Menu gồm: Trợ lý AI (trang chủ `/`, thay Dashboard cũ; tab "Cần làm" giữ danh sách nhắc tái khám và lô hết hạn; nhắc tái khám cũng hiện trên chuông thông báo), Bệnh nhân, Phiếu khám, Danh sách thuốc, Báo cáo, và nhóm Quản lý kho (Tồn kho, Kiểm kê, Chuyển kho, Nhập kho, Xuất kho).
- Trang server kiểm tra session rồi render client component (`*-management.tsx`, `*-workspace.tsx`). Client component gọi API bằng `fetch`.
- Bảng dữ liệu hỗ trợ kéo thả cột, resize cột và lưu preference vào `localStorage`. Không đọc `localStorage` trực tiếp trong render, để tránh hydration mismatch.
- Quy ước UI (layout compact, form grid, dấu `*` cho field bắt buộc, token màu sáng/tối) nằm trong `AGENTS.md` và `design-system/th-clinic/`.
