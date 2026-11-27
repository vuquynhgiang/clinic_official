# Hướng dẫn phát triển

## Cài đặt local

Yêu cầu: Node.js 24.11.x (theo `.nvmrc`), npm, và Docker Desktop (hoặc PostgreSQL 18).

```bash
cp .env.example .env
cp .env.test.example .env.test
npm ci
docker compose up -d db db-test
npm run db:deploy        # áp dụng migration vào DB development
npm run db:generate      # generate Prisma client vào src/generated/prisma
npm run dev
```

Tạo tài khoản đăng nhập bằng script (mật khẩu tối thiểu 12 ký tự):

```bash
THCLINIC_ADMIN_USERNAME=bacsi THCLINIC_ADMIN_PASSWORD='mat-khau-du-dai' THCLINIC_ADMIN_DISPLAY_NAME='Bác sĩ' npm run auth:seed
```

Trước khi nhập kho, cần khởi tạo vị trí kệ (4 tầng) bằng `POST /api/inventory/locations` với body `{ "action": "initialize" }`, gửi kèm cookie session. Component `src/app/inventory/storage-management.tsx` có sẵn nút này nhưng hiện chưa được trang nào render.

## Database

| Service | Cổng | Database | Dùng cho |
|---|---|---|---|
| `db` | 5433 | `thclinic` | Development (`.env`) |
| `db-test` | 5434 | `thclinic_test` | Test (`.env.test`) |

**Migration:**

- Tạo migration mới bằng `npm run db:migrate` (`prisma migrate dev`).
- Ràng buộc mà Prisma không biểu diễn được (CHECK, trigger, seed dữ liệu) phải viết tay trong `migration.sql`.
- Không sửa hoặc đổi tên migration đã được áp dụng ở môi trường khác.
- Migration có seed dữ liệu (ví dụ `20260924000027_document_code_sequences`) nên được chạy thử trên bản sao DB dev trước.

**Chuyển dữ liệu dev local lên Neon (production):**

```bash
SOURCE_DATABASE_URL="postgresql://postgres:xxx@localhost:5432/th_clinic?schema=public" \
TARGET_DATABASE_URL="postgresql://neondb_owner:xxx@ep-xxx-pooler.xxx.aws.neon.tech/neondb?sslmode=require" \
node scripts/migrate-dev-to-neon.mjs
```

Script `scripts/migrate-dev-to-neon.mjs` tự động `pg_dump` (SOURCE) → `pg_restore --clean` (TARGET, ghi đè toàn bộ) → xác minh lại bằng `prisma migrate status`. Yêu cầu gõ `CONFIRM` trước khi chạy vì đây là thao tác phá hủy dữ liệu hiện có trên TARGET; chỉ chấp nhận SOURCE là localhost và TARGET có hostname chứa `neon.tech`. Cần cài PostgreSQL client tools (`pg_dump`/`pg_restore`) — trên Windows script tự dò trong `C:\Program Files\PostgreSQL\<version>\bin` nếu không có trong PATH.

Lưu ý: connection string Neon cần `&schema=public` khi dùng với Prisma CLI — Neon mặc định `search_path` rỗng trên role chủ sở hữu nên Prisma không tự tìm thấy bảng nếu thiếu tham số này.

## Lệnh kiểm tra

```bash
npm run lint
npm run typecheck
npm test          # prisma generate → guard DB test → migrate deploy → vitest run
npm run build
```

Test integration chạy trên PostgreSQL thật:

- `scripts/assert-test-database.mjs` (trước khi migrate) và `assertSafeTestDatabase()` (trước mỗi lần reset) **chặn** mọi `DATABASE_URL` không phải `postgresql://localhost|127.0.0.1|[::1]/thclinic_test`.
- `tests/inventory/test-database.ts#resetTestDatabase()` xóa dữ liệu theo đúng thứ tự khóa ngoại. Riêng ledger dùng `TRUNCATE`, vì trigger append-only chặn `DELETE`. **Khi thêm bảng mới phải thêm bảng đó vào hàm reset.**
- Vitest chạy tuần tự (`fileParallelism: false`), vì mọi file test dùng chung một DB.
- Route handler được test trực tiếp bằng cách gọi hàm `GET`/`POST` với `new Request(...)`. Session được mock qua `vi.mock("@/server/auth/application/session-guard")`.

Mỗi story phải giữ được acceptance flow của các story đã xong (xem *Cross-story regression gate* trong `AGENTS.md`). Tối thiểu cần chạy lại flow đăng nhập → trang chủ (Trợ lý AI) → mở route → đăng xuất → đăng nhập lại.

## Quy ước code

### Thêm một nghiệp vụ ghi mới

1. `domain/`: schema Zod, lỗi nghiệp vụ có `code`, và hàm fingerprint (request hash).
2. `application/`: parse input, tính hash, gọi repository qua `withTransactionRetry`.
3. `adapters/`: trong `$transaction`, lần lượt kiểm tra idempotency, validate tham chiếu (tồn tại + `active`), ghi dữ liệu, ghi `audit_events`.
4. `route.ts`: gọi `getCurrentDoctor()`, chặn production nếu cần, parse JSON, map lỗi domain sang HTTP status.
5. Nếu nghiệp vụ làm thay đổi tồn: ghi qua `postLedgerEntryInTransaction`, không `UPDATE stock_by_location` ở nơi khác.
6. Viết test cho các trường hợp: đúng, sai dữ liệu, thiếu tồn, replay cùng key, key trùng khác payload, và đồng thời nếu có cấp mã.

### Ngày giờ

Dùng `src/shared/clinic-date.ts`. **Không** dùng `new Date(y, m, d)`, `getDate()` hay `toLocaleDateString()` theo giờ local cho ngày lịch.

| Loại | Lưu | Truyền qua API | Xử lý |
|---|---|---|---|
| Thời điểm (`createdAt`, `performedAt`…) | `timestamptz` (UTC) | ISO 8601 có `Z`/offset | Frontend hiển thị theo giờ local |
| Ngày lịch (hạn dùng, ngày sinh, ngày phiếu, ngày khám) | `date` | `"YYYY-MM-DD"` | Backend: `dateOnlyToDate()` → `Date` 00:00 UTC, đọc bằng `getUTC*`/`dateToDateOnly()`. Frontend: `formatDateOnlyVi()` |
| "Hôm nay", ngày nghiệp vụ | | | Chỉ backend quyết định, dùng `clinicToday()`/`clinicTodayDate()` theo `Asia/Ho_Chi_Minh` |

### UI

- Màn hình dùng layout compact; không lặp tiêu đề mà shell đã hiển thị.
- Form theo nhóm dùng grid full-width. Field bắt buộc có dấu `*` đỏ cùng dòng với label.
- Bảng dữ liệu: card full-width, kéo thả và resize cột, lưu preference, phân trang. Action dùng icon có tooltip và `aria-label`.
- Màu sắc đi qua design token, bảo đảm theme sáng và tối như nhau. Xem `design-system/th-clinic/MASTER.md`.
- Mã phiếu trong popup là read-only và chỉ là preview; mã thật do backend cấp.

## Vấn đề đã biết

Theo dõi chi tiết trong [`_bmad-output/implementation-artifacts/code-review-2026-09-24.md`](../_bmad-output/implementation-artifacts/code-review-2026-09-24.md). Các mục còn mở:

- `POST /api/inventory/ledger` không kiểm tra session (chỉ chạy được ngoài production).
- Chưa có phân quyền theo vai trò, và chưa có middleware xác thực tập trung.
- Các cột `@db.Date` có `@default(now())` lấy ngày theo timezone của phiên PostgreSQL (UTC). Code hiện luôn truyền giá trị nên chưa ảnh hưởng.

Đã xử lý (2026-09-27):

- `GET /api/inventory/receipts` giờ phân trang cùng contract `page`/`pageSize`/`search`/`total`/`totalPages` như 3 loại phiếu kho còn lại.
- `prescriptions.total_amount_vnd`: bỏ việc tính lại từ `prescription_lines` ở tầng đọc, chỉ còn một nguồn duy nhất là cột đã lưu; thêm validate chặn tổng vượt giới hạn `Int32` trước khi ghi thay vì để Postgres báo lỗi overflow.
- Unique index của `lots` (`medicine_id`, `lot_number`, `expired_date`) đổi sang `NULLS NOT DISTINCT` (migration `20260927000001_lot_expiry_nulls_not_distinct`), chặn trùng lô khi `expired_date` là NULL.

## Kiểm thử SSO đầu-cuối (TH Clinic + Ecosystem)

`scripts/e2e/sso-e2e.sh` dựng ba dịch vụ thật (Ecosystem API ở 3012, dịch vụ cấp phát ở 4011, TH Clinic chế độ dùng chung ở 3021) trên hai DB riêng tạo lại mỗi lần chạy (`thclinic_sso_e2e` trên cụm test của `.env.test`, `medpharma_sso_e2e` trên cụm DB test của Ecosystem), rồi chạy `scripts/e2e/sso-e2e.mjs`: cấp phát và kích hoạt, một lần đăng nhập vào hai phòng khám, cách ly dữ liệu, các kiểu tấn công (state, phát lại mã, mã của phòng khám khác, redirect lạ, khóa dịch vụ giả), PKCE mobile, khóa nhân viên, Ecosystem ngừng hoạt động.

```bash
ECOSYSTEM_DIR=/đường/dẫn/EcosystemClinic [ECO_ENV_FILE=/đường/dẫn/.env.test-của-Ecosystem] scripts/e2e/sso-e2e.sh
```

Cần: PostgreSQL test của cả hai bên và Redis của Ecosystem đang chạy, cổng 3012/4011/3021 trống, `*.localhost` phân giải về máy (macOS mặc định có). `next dev` có thể thêm `.next-e2e` vào `tsconfig.json`: hoàn lại trước khi commit.

