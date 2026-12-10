# Kiến trúc

Kiến trúc **bên trong** ứng dụng TH Clinic (repo này): stack, cấu trúc mã, đường đi của một request, tenant, xác thực, phân quyền, transaction và các tích hợp. Quan hệ giữa TH Clinic với Ecosystem API và patient-api nằm ở [kien-truc-he-sinh-thai.md](kien-truc-he-sinh-thai.md).

Nội dung phản ánh code tại nhánh `tenant-id-spike`, commit `d129fcd` (10/12/2026). Khi tài liệu và code lệch nhau, code là chuẩn.

---

## 1. Tổng quan

TH Clinic là **một ứng dụng Next.js** chứa cả giao diện web lẫn API. Hai app Expo gọi vào hệ thống: app nhân viên gọi thẳng API của repo này, còn app bệnh nhân gọi patient-api.

```text
 Trình duyệt (web)        App nhân viên (apps/mobile)
   cookie phiên              Authorization: Bearer
        │                           │
        ▼                           ▼
 ┌──────────────────────────────────────────────────────────┐
 │ src/proxy.ts  (chạy trước mọi request)                   │
 │  tenant theo Host · giới hạn tốc độ · cờ gói · chỉ xem   │
 │  · tự làm mới phiên                                      │
 └───────────────┬──────────────────────────┬───────────────┘
                 ▼                          ▼
   Trang server (src/app/(clinic))   Route handler (src/app/api)
   requirePagePermission()           guardRoute() / withPermission()
                 │                          │
                 └────────────┬─────────────┘
                              ▼
           src/server/<context>  (domain → application → adapters)
                              │
           ┌──────────────────┼──────────────────────────────┐
           ▼                  ▼                              ▼
     PostgreSQL         Kho tệp (local / R2)      Dịch vụ ngoài: Ecosystem,
     (Prisma 7)                                   patient-api, Gemini/OpenAI,
                                                  Ollama
```

---

## 2. Stack

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node.js | 24.11.x (`.nvmrc`) | `package.json` giới hạn `>=24.11.0 <25` |
| Next.js | 16.3 (App Router) | Route handler khai báo `runtime = "nodejs"`. `src/proxy.ts` là middleware kiểu Next 16. API của Next 16 khác các bản trước; xem `node_modules/next/dist/docs/` |
| React | 19.3 | |
| TypeScript | 6.0 | |
| Ant Design | 6 | Kèm `@ant-design/nextjs-registry`. Theme ở `src/app/theme-provider.tsx` |
| Prisma | 7.10, dùng `@prisma/adapter-pg` | Client được generate vào `src/generated/prisma` |
| PostgreSQL | 18 (Docker `postgres:18.6-alpine`) | Dev ở cổng 5433, test ở cổng 5434 (`docker-compose.yml`) |
| Zod | 4 | Validate input ở tầng domain |
| Vitest | 5 | Test integration chạy trên PostgreSQL thật |
| Kho tệp | Ổ đĩa local hoặc Cloudflare R2 (`@aws-sdk/client-s3`) | Ảnh thu nhỏ tạo bằng `sharp` |
| LLM | Gemini (`@google/generative-ai`), OpenAI, Ollama (Qwen nội bộ) | Trợ lý AI dùng Gemini. OCR phiếu nhập dùng LLM hoặc Tesseract (`tesseract.js`) |
| Khác | `exceljs` (nhập/xuất Excel), `jspdf` + `html2canvas-pro` (in), `recharts`, `@fullcalendar/react`, `@dnd-kit` | |

---

## 3. Cấu trúc thư mục

```text
prisma/
  schema.prisma              Mô hình dữ liệu (81 model)
  migrations/                Migration SQL viết tay (trigger, CHECK, seed mà schema không thể hiện)
  tenancy/enable-rls.sql     Bật RLS cho database dùng chung. Không nằm trong chuỗi migration
scripts/                     Seed tài khoản, đặt lại mật khẩu, chặn test chạy nhầm DB, migrate dữ liệu cũ,
  tenancy/                   cấp phát tenant, audit RLS, đồng bộ danh mục dùng chung, provision-server
seed/                        Seed danh mục thuốc, địa chỉ hành chính
src/
  proxy.ts                   Chạy trước mọi request (mục 5)
  instrumentation.ts         Log tập trung mọi lỗi server chưa được xử lý (onRequestError)
  app/
    (clinic)/                Trang nghiệp vụ, dùng chung layout và shell: patients, visits, appointments,
                             waiting-room, paraclinical, pharmacy, inventory, reports, debts,
                             accounts, settings, profile, tro-ly-ai, forbidden
    login/                   Trang đăng nhập
    api/                     Route handler, chia theo context (xem api.md)
    components/              Shell, bảng, form chuẩn, modal dùng chung
  server/                    Logic backend, chia theo bounded context (mục 4)
  shared/                    Code thuần dùng chung cho server và client: ngày giờ, đơn vị thuốc,
                             đơn thuốc quốc gia, quy trình, điều hướng, mẫu in...
  generated/prisma/          Prisma client (tự sinh, không sửa tay)
apps/
  mobile/                    App Expo cho nhân viên, gọi API của repo này
  patient-app/               App Expo cho bệnh nhân, gọi patient-api (repo EcosystemClinic)
tests/                       Vitest, chia theo context: auth, authz, tenancy, inventory, clinical, pharmacy...
design-system/th-clinic/     Token và quy ước giao diện
_bmad-output/                Artifact BMAD: planning, spec, review
```

---

## 4. Bounded context ở backend

Mỗi thư mục trong `src/server/` là một context. Context lớn chia thành ba lớp (mục 4.1); context nhỏ chỉ có vài file phẳng.

| Context | Trách nhiệm | Tổ chức |
|---|---|---|
| `inventory/` | Sổ cái kho, số dư tồn, phiếu nhập/kiểm kê/chuyển/xuất, operation và correction, FEFO, cảnh báo, báo cáo kho, OCR hóa đơn nhập (`ocr/`) | 3 lớp |
| `clinical/` | Bệnh nhân, lịch hẹn, phòng chờ, lượt khám, chẩn đoán, toa thuốc, cận lâm sàng, dữ liệu in | 3 lớp |
| `pharmacy/` | Quầy dược: bán thuốc theo toa (xuất kho FEFO và thu tiền trong cùng transaction), hủy phiếu bán | Phẳng |
| `medicine/` | Danh mục thuốc, quy cách, liên kết danh mục thuốc quốc gia | 3 lớp |
| `warehouse/` | Danh mục kho và vị trí | Phẳng |
| `reports/` | Báo cáo tự tạo, dataset | 3 lớp |
| `reminders/` | Nhắc tái khám | 3 lớp |
| `assistant/` | Trợ lý AI: hội thoại, tool chỉ đọc, bản nháp chờ xác nhận (xem [assistant.md](assistant.md)) | 3 lớp |
| `imports/` | Nhập Excel/CSV cho thuốc, bệnh nhân, phiếu kho (registry + template) | Phẳng |
| `auth/` | Đăng nhập, phiên, làm mới token, SSO, đổi phòng khám, đổi mật khẩu | `domain/`, `application/`, `http/` |
| `authz/` | Danh mục quyền, ma trận vai trò, guard cho route và trang | Phẳng |
| `entitlement/` | Hỏi Ecosystem về gói cước, cờ tính năng, trạng thái thuê bao và nhân sự | Phẳng |
| `tenancy/` | Ngữ cảnh tenant, Prisma theo tenant, xác định tenant theo Host, header ký HMAC, giới hạn tốc độ, mã hóa cấu hình | Phẳng |
| `accounts/`, `settings/` | Tài khoản nhân viên; cấu hình phòng khám (chi nhánh, thương hiệu, mẫu in, vai trò, kho) | `application/` |
| `patient-app/` | Outbox và đồng bộ dữ liệu sang patient-api | Phẳng |
| `integrations/national-rx/` | Dựng payload và cấp mã đơn thuốc quốc gia | Phẳng |
| `storage/` | Giao diện kho tệp, hai cài đặt local và R2, ảnh thu nhỏ | Phẳng |
| `shared/` | `DomainError`, cấp mã phiếu theo ngày, `upsertBy` an toàn với tenant | Phẳng |
| `db/prisma.ts` | Singleton `PrismaClient`, tự chọn client thường hoặc client theo tenant | |

### 4.1 Ba lớp

```text
domain/        Schema Zod, kiểu dữ liệu, lỗi nghiệp vụ, hàm thuần (fingerprint, tính toán)
application/   Use case: parse input → gọi repository → retry transaction. Chỉ phụ thuộc interface repository
adapters/      Cài đặt repository bằng Prisma: mở transaction, khóa dòng, ghi audit
```

Quy tắc phụ thuộc: `adapters → application → domain`. Domain không import Prisma hay Next.

### 4.2 Lõi dùng chung không được đi vòng

- **Ghi sổ cái kho:** `postLedgerEntryInTransaction` trong `inventory/application/post-ledger-entry.ts`. Mọi phiếu kho, quầy dược, correction và hoàn kho đều gọi hàm này.
- **Retry transaction:** `withTransactionRetry` và `isRetryableTransactionError`, cùng file trên.
- **Cấp mã phiếu theo ngày:** `shared/document-code-sequence.ts` và `allocateDailySequence` (`shared/upsert.ts`).
- **Ngày giờ:** `src/shared/clinic-date.ts`.

---

## 5. Đường đi của một request

### 5.1 Proxy (`src/proxy.ts`)

Proxy chạy trước mọi đường dẫn, trừ file tĩnh. Các bước theo thứ tự:

1. **Xóa header `x-tenant-ctx`** mà client tự gửi. Header này chỉ proxy được đặt.
2. **Chế độ nhiều tenant** (`TENANCY_MODE=shared`):
   - Xác định tenant theo `Host`. Tên miền lạ hoặc tenant tạm ngưng trả 404.
   - Giới hạn tốc độ theo tenant cho `/api/*` (trừ `/api/health`). Vượt ngưỡng trả 429 `RATE_LIMITED`.
   - Nạp cấu hình tenant, gắn header đã ký `x-tenant-ctx`, rồi chạy tiếp trong `runWithTenant`.
3. `/api/auth/*` đi tiếp ngay; các route này tự quản lý cookie.
4. **Chỉ với request có thông tin đăng nhập** (cookie hoặc Bearer):
   - Thiếu cờ gói cho đường dẫn đó → 403 `ERR_PLAN_UPGRADE_REQUIRED`. Áp cho cả request đọc.
   - Thuê bao ở trạng thái chỉ xem mà request là API ghi → 403 `SUBSCRIPTION_READ_ONLY`.
   - Không lấy được trạng thái từ Ecosystem thì **không chặn**, để không khóa nhầm phòng khám đang khám bệnh.
5. **Tự làm mới phiên:** access token còn hạn thì đi tiếp. Hết hạn mà refresh token còn hạn thì proxy xoay token, ghi cookie mới vào cả request đang chuyển tiếp lẫn response.

Proxy **không** phải lớp xác thực cuối. Trang và route vẫn tự kiểm tra phiên với database (mục 7).

### 5.2 Route handler

Mẫu chuẩn, lấy từ `src/app/api/pharmacy/sales/route.ts`:

```ts
export const runtime = "nodejs";

async function postHandler(request: Request): Promise<Response> {
  const doctor = await requireDoctor();
  if (!doctor) return unauthorized();
  try {
    const key = parseOrThrow(IdempotencyKeySchema, request.headers.get("idempotency-key"), "...");
    const input = parseOrThrow(CreateSaleSchema, await readJson(request), "...");
    const item = await new PrismaPharmacyRepository(getPrismaClient()).createSale(input, doctor.id, key);
    schedulePatientAppSync({ force: true });   // việc phụ, chạy sau khi đã trả lời
    return Response.json({ item }, { status: 201 });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_sale_create_unhandled_error"); }
}

export const POST = guardRoute("pharmacy.dispense", postHandler);
```

Luồng một request ghi:

```text
route.ts
  ├─ guardRoute(permission)        → 401 chưa đăng nhập · 403 FORBIDDEN / ERR_PLAN_UPGRADE_REQUIRED
  ├─ (một số endpoint kho) chặn khi NODE_ENV=production
  ├─ parse header + JSON bằng Zod   → 400 VALIDATION_ERROR
  ├─ application service / repository
  │    └─ withTransactionRetry → $transaction {
  │          kiểm tra idempotency → validate tham chiếu → ghi (ledger qua postLedgerEntryInTransaction)
  │          → audit_events → outbox patient-app }
  ├─ việc phụ sau response (after()): đồng bộ patient-app
  └─ map lỗi: DomainError → HTTP status theo code; lỗi lạ → 500 INTERNAL_ERROR, log tên sự kiện
```

Route handler **không chứa nghiệp vụ**. Ngoại lệ cũ: phiếu nhập kho vẫn kiểm tra vị trí và thuốc ngay trong route.

### 5.3 Trang server

`src/app/(clinic)/layout.tsx` kiểm tra phiên rồi render `ClinicShell`. Mỗi `page.tsx` gọi `requirePagePermission(...)`: chưa đăng nhập thì trả `null` (layout đã chuyển về `/login`), thiếu quyền thì chuyển tới `/forbidden`. Sau đó trang render client component (`*-management.tsx`, `*-workspace.tsx`); client component gọi API bằng `fetch`.

`getCurrentDoctor()` được bọc `React.cache`, nên layout và page cùng gọi mà chỉ tốn một truy vấn.

### 5.4 Xử lý lỗi

- `DomainError` (`src/server/shared/domain-error.ts`) mang `code`. `statusForDomainErrorCode` ánh xạ code sang HTTP status, `domainErrorResponse` dựng body `{ error: { code, message } }`.
- `internalErrorResponse(event, error, message)` trả 500 và log tên sự kiện cùng tên lỗi, không log dữ liệu bệnh nhân.
- `src/instrumentation.ts` là lưới an toàn cuối: log mọi lỗi server chưa được route hay error boundary nào bắt.

---

## 6. Nhiều tenant

Chi tiết lược đồ, RLS và vận hành nằm ở [data-model.md](data-model.md) (mục "Nhiều tenant") và [kien-truc-he-sinh-thai.md](kien-truc-he-sinh-thai.md) (mục 4). Phần dưới tóm tắt cách code hiện thực.

| Chế độ | `TENANCY_MODE` | Client Prisma |
|---|---|---|
| Database riêng (mỗi phòng khám một DB) | không đặt | `PrismaClient` thường. Mọi dòng mang tenant "nil", cấu hình đọc từ `process.env` |
| Database dùng chung, có RLS | `shared` | `createTenantPrisma` (`tenancy/tenant-prisma.ts`) |

Client theo tenant hoạt động như sau:

- **Một pool kết nối cho mọi tenant.** Mỗi thao tác chạy trong một transaction mở đầu bằng `SELECT app_begin(tenant)`. Hàm này đặt `app.tenant_id` cục bộ trong transaction, nên không có trạng thái phiên nào rò qua pool (tương thích PgBouncer ở chế độ transaction).
- **Tenant được chốt ngay lúc gọi**, không đợi tới lúc `await`, vì Prisma chạy truy vấn ngoài ngữ cảnh AsyncLocalStorage.
- Gọi model nghiệp vụ ngoài ngữ cảnh tenant thì **ném lỗi**. Các model dùng chung (`tenant`, `tenantDomain`, `province`, `ward`, `icd10*`, `nationalDrug*`) truy cập được không cần tenant.
- `$transaction` dạng callback và dạng mảng đều được bọc để `app_begin` nằm trong cùng transaction.

**Ngữ cảnh tenant** (`tenancy/tenant-context.ts`):
- Một `AsyncLocalStorage` duy nhất, gắn trên `globalThis`, vì Next đóng gói proxy và route thành nhiều bundle.
- Route và trang chạy ngoài ngữ cảnh mà proxy đặt, nên chúng đọc tenant từ header đã ký `x-tenant-ctx` qua kho request nội bộ của Next. Nếu nâng cấp Next làm hỏng cơ chế này, mọi truy cập sẽ báo "ngoài ngữ cảnh tenant" chứ không lặng lẽ đọc nhầm dữ liệu.

**Cấu hình theo tenant** (`TenantRuntimeConfig`) gồm khóa dịch vụ Ecosystem (lưu mã hóa AES-256-GCM, giải bằng `TENANT_CONFIG_KEY`), URL patient-api, cờ bật trợ lý và tiền tố kho tệp. Bộ đệm trong tiến trình phải khóa theo tenant, ví dụ `lastAutoRunByTenant` trong `patient-app/auto-sync.ts`.

Hai ràng buộc khi viết code:
- Không chạy `prisma migrate dev`, vì schema cố ý lệch DB ở chỉ mục duy nhất. Viết migration tay; bảng mới gọi `tenancy_adopt_table('ten_bang')`.
- Không dùng `delegate.upsert` ở bảng có khóa theo tenant. Dùng `upsertBy` hoặc `allocateDailySequence`.

---

## 7. Xác thực và phiên

| Thành phần | Chi tiết |
|---|---|
| Tài khoản | `doctor_accounts`. Mật khẩu hash bằng scrypt (`scrypt$N$r$p$salt$key`), so sánh bằng `timingSafeEqual` |
| Access token | Ngẫu nhiên 32 byte, sống **15 phút**. DB chỉ lưu SHA-256 (`auth_sessions.token_hash`). Cookie `thclinic_session` |
| Refresh token | Sống **7 ngày**, xoay vòng mỗi lần làm mới. Cookie `thclinic_refresh` |
| Cookie gợi ý | `thclinic_access_exp` (không HttpOnly) chứa thời điểm hết hạn, để proxy khỏi truy vấn DB ở mỗi request. Chỉ là gợi ý hiệu năng; giả mạo cookie này không vượt được kiểm tra thật ở `session-guard.ts` |
| Thuộc tính cookie | `HttpOnly`, `SameSite=Lax`, host-only, thêm `Secure` ở production |
| App mobile | Gửi `Authorization: Bearer <access token>`. `getCurrentDoctor()` ưu tiên Bearer, sau đó mới đọc cookie |
| SSO | OAuth 2.0 Authorization Code qua Ecosystem, bắt đầu từ `/api/auth/sso/start` (`auth/application/sso-login.ts`). Mọi kiểu đăng nhập đều tạo phiên qua `startSession` |
| Đăng nhập cục bộ khi nhiều tenant | Dạng `tên@slug` hoặc `tên@tên-miền` (`tenancy/login-username.ts`) |
| Đổi mật khẩu | Thu hồi mọi phiên khác của tài khoản |
| Audit | Đăng nhập, đăng xuất, đổi mật khẩu và mọi thao tác nghiệp vụ ghi `audit_events` |

---

## 8. Phân quyền và gói cước

### 8.1 Quyền

- Quyền đặt tên dạng `<đối tượng>.<hành động>`, liệt kê trong `authz/permissions.ts`. Ví dụ: `visit.complete`, `pharmacy.dispense`, `stock.cost.view`, `assistant.use`.
- Vai trò phòng khám đến từ Ecosystem: `OWNER`, `MANAGER`, `RECEPTIONIST`, `DOCTOR`, `TECHNICIAN`, `CASHIER`, `PHARMACIST`, `STOREKEEPER`. Ma trận vai trò–quyền ở `authz/role-matrix.ts`. Phòng khám có thể ghi đè quyền của vai trò (`role-overrides.ts`).
- **Quyền hiệu lực = quyền theo vai trò ∩ cờ gói.** Ánh xạ quyền → cờ gói nằm ở `PERMISSION_PLAN_FLAGS`.
- `RBAC_MODE` có ba giá trị:

| Giá trị | Hành vi |
|---|---|
| `off` (mặc định) | Không kiểm tra quyền |
| `shadow` | Chỉ log `rbac_would_deny`, vẫn cho qua |
| `enforce` | Chặn thật |

### 8.2 Guard (`authz/guards.ts`)

| Hàm | Dùng cho | Hành vi |
|---|---|---|
| `guardRoute(permission, handler, options)` | Route API | 401 nếu chưa đăng nhập, 403 nếu thiếu quyền. Gắn `guardedBy` để test kiểm tra mọi route đã khai báo quyền. `options.any`: chỉ cần một quyền. `options.redactCost`: bỏ `purchasePrice` khỏi JSON khi thiếu `stock.cost.view` |
| `withPermission(permission, handler)` | Route API mới | Như trên, nhưng truyền sẵn `doctor` vào handler |
| `requirePagePermission(permission)` | Trang server | Thiếu quyền thì chuyển tới `/forbidden` trước khi đọc dữ liệu |
| `canNow(doctor, permission)` | Rẽ nhánh trong logic | Ví dụ: giữ nguyên giá vốn khi người sửa thuốc không được xem giá vốn |

Thao tác ghi bị từ chối được ghi `audit_events` với action `rbac.denied`.

Backend là nơi quyết định quyền. UI ẩn hay hiện nút (`src/app/components/permissions.tsx`) chỉ để tiện.

### 8.3 Gói cước và thuê bao (`entitlement/`)

- `entitlement-client.ts` gọi `GET /entitlement` của Ecosystem bằng khóa dịch vụ của tenant, kèm bộ đệm (TTL do Ecosystem trả về).
- Không gọi được Ecosystem thì dùng bản đệm. Đệm đã hết hạn thì giữ chế độ hiện tại, không khóa phòng khám.
- Chưa cấu hình Ecosystem (`ECOSYSTEM_URL` trống) thì mọi tính năng mở và không có chế độ chỉ xem.
- `staff-client.ts` đồng bộ vai trò và trạng thái khóa tài khoản từ Ecosystem.

---

## 9. Transaction, retry, idempotency

### 9.1 Mức cô lập

| Thao tác | Mức cô lập | Lý do |
|---|---|---|
| Ghi ledger, xác nhận phiếu kho, điều chỉnh, operation, sửa/hủy phiếu nháp | Serializable | Đọc số dư rồi ghi; cần chống race giữa các giao dịch kho |
| Bán thuốc và hủy phiếu bán ở quầy dược | Serializable | Xuất kho FEFO và ghi thanh toán trong cùng transaction |
| Tạo phiếu kho (nhập, kiểm kê, chuyển, xuất) | Read Committed | Cấp mã bằng `INSERT ... ON CONFLICT DO UPDATE` trên dòng sequence. Request đồng thời xếp hàng chờ khóa dòng thay vì lỗi serialization. Tạo phiếu không ghi tồn |
| Lượt khám, toa thuốc | Mặc định (Read Committed) | Toa khóa bằng `SELECT ... FOR UPDATE` trên prescription và visit |

Số dư không bao giờ âm vì câu lệnh cập nhật có điều kiện, kèm CHECK ở database:

```sql
UPDATE stock_by_location SET qty_on_hand = qty_on_hand + $delta
WHERE location_id = $l AND medicine_id = $m AND lot_id = $lot AND qty_on_hand + $delta >= 0
RETURNING id
```

Không có dòng nào được trả về nghĩa là `INSUFFICIENT_STOCK`.

### 9.2 Retry

- `isRetryableTransactionError(error)` nhận `P2034` (serialization), `P2002` (unique, do race khi insert) và `P2010` khi driver pg báo `TransactionWriteConflict` hoặc `40001`.
- `withTransactionRetry(run, attempts = 3)` chạy lại tối đa 3 lần với lỗi retry được. Lỗi nghiệp vụ ném ra ngay.

Retry chỉ an toàn vì mọi thao tác ghi đều idempotent: ở lần chạy lại, transaction thấy bản ghi đã tồn tại và trả về kết quả cũ.

### 9.3 Idempotency

| Nghiệp vụ | Nguồn key | Nơi lưu | Replay | Key trùng, payload khác |
|---|---|---|---|---|
| Ghi ledger đơn lẻ | `idempotencyKey` trong body | `inventory_ledger.idempotency_key` | 200 | 409 `IDEMPOTENCY_CONFLICT` |
| Operation (chuyển/hủy/trả NCC/correction) | `idempotencyKey` trong body | `inventory_operation_requests` | 200 | 409 |
| Tạo phiếu nhập/kiểm kê/chuyển/xuất | Header `Idempotency-Key`; thiếu thì server sinh UUID | Cột `create_idempotency_key` của phiếu | 200 | 409 |
| Xác nhận phiếu kiểm kê/chuyển/xuất | `idempotencyKey` trong body hoặc header (bắt buộc) | `confirm_idempotency_key` | 200 | 409 |
| Xác nhận/đóng phiếu nhập | Id phiếu (khóa ledger `receipt:<id>:line:<lineId>`) | Trạng thái phiếu và ledger | 200 | 409 nếu hành động khác trạng thái |
| Tạo bệnh nhân, tạo lượt khám | Header `Idempotency-Key` (bắt buộc) | `patient_create_requests`, `visit_create_requests` | Trả bản ghi cũ | 409 `CONFLICT` |
| Bán thuốc ở quầy dược | Header `Idempotency-Key` (bắt buộc) | Phiếu bán thuốc | Trả phiếu cũ | 409 |

Request hash là SHA-256 của payload đã chuẩn hóa, ở một số nghiệp vụ cộng thêm người thực hiện. Hash phân biệt "gửi lại đúng request" với "dùng lại key cho request khác".

---

## 10. Tích hợp và việc chạy nền

| Tích hợp | Mã nguồn | Cách hoạt động |
|---|---|---|
| **Ecosystem API** | `entitlement/`, `auth/application/sso-login.ts`, `clinic-switch.ts` | Gói cước, thuê bao, nhân sự, SSO, đổi phòng khám. Cấp phát tenant đi theo chiều ngược lại, qua dịch vụ riêng `scripts/tenancy/provision-server.mjs` |
| **patient-api** | `patient-app/` | **Outbox pattern.** `enqueuePatientAppChange` ghi `patient_app_outbox` trong chính transaction nghiệp vụ, nên nghiệp vụ thành công thì sự kiện không mất. Sau khi trả lời người dùng, `schedulePatientAppSync` (dùng `after()` của Next) đẩy outbox sang patient-api. Sửa hồ sơ được giãn cách 30 giây; khám xong hoặc bán thuốc thì đẩy ngay. Lỗi đồng bộ không làm hỏng thao tác gốc |
| **Đơn thuốc quốc gia** | `integrations/national-rx/` | Dựng payload và cấp mã đơn khi hoàn thành phiếu khám. Bật/tắt qua cấu hình |
| **Kho tệp** | `storage/` | `FILE_STORAGE_PROVIDER` là `local` (mặc định, thư mục `storage/files`) hoặc R2. Khi nhiều tenant, mọi đường dẫn vật lý có tiền tố `storagePrefix` của tenant (`PrefixedFileStorage`); khóa logic lưu trong DB không đổi |
| **LLM cho Trợ lý AI** | `assistant/` | Gemini. Tool chỉ đọc; thao tác ghi tạo `assistant_drafts` và chỉ thành phiếu kho khi người dùng xác nhận. Xem [assistant.md](assistant.md) |
| **OCR hóa đơn nhập** | `inventory/ocr/` | `OCR_MODE`: `llm`, `local` (Tesseract) hoặc `hybrid`. Ollama (Qwen nội bộ) làm dự phòng khi Gemini lỗi |

---

## 11. Frontend

- Mọi trang nghiệp vụ nằm trong route group `src/app/(clinic)/`, dùng chung `layout.tsx`, `loading.tsx`, `error.tsx` và shell `src/app/components/clinic-shell.tsx`.
- Menu sinh từ `src/shared/navigation.ts`, ẩn mục theo quyền hiệu lực. Trang chủ `/` là Trợ lý AI, thay Dashboard cũ.
- Banner thuê bao (`subscription-banner.tsx`, `subscription-read-only.tsx`) hiển thị khi thuê bao sắp hết hạn hoặc đang ở chế độ chỉ xem.
- Component dùng chung: `clinic-table.tsx` (kéo thả cột, resize, lưu preference vào `localStorage`), `std-form.ts` và `std-form-nav.tsx` (form chuẩn), `modal-title.tsx`, `import-dialog.tsx`, `global-search.tsx`.
- Không đọc `localStorage` trực tiếp trong render. Dùng `use-hydrated.ts` hoặc snapshot để tránh lỗi hydration; các popup phiếu kho chỉ render sau khi hydrate.
- Quy ước giao diện: [ui-style.md](ui-style.md), mục UI trong `AGENTS.md`, và `design-system/th-clinic/`.

---

## 12. App di động

| App | Thư mục | Gọi tới | Xác thực |
|---|---|---|---|
| App nhân viên | `apps/mobile/` (Expo) | API của repo này | Bearer token, cùng bảng phiên với web. Cần cờ gói `ALLOW_MOBILE` |
| App bệnh nhân | `apps/patient-app/` (Expo) | patient-api, **không** gọi TH Clinic | OTP qua SMS, tách hẳn đăng nhập nhân viên. Xem [patient-app-giai-doan-1.md](patient-app-giai-doan-1.md) |

Mỗi app có `package.json` riêng. Chạy bằng `npm run dev:mobile` hoặc `npm run patient:start`; `npm run dev:all` chạy web và mobile cùng lúc.

---

## 13. Kiểm thử

- `npm test`: Vitest trên PostgreSQL thật (`thclinic_test`), không mock DB. `scripts/assert-test-database.mjs` chặn chạy nhầm vào DB dev hoặc production.
- `npm run test:shared`: chạy lại bộ test trên database dùng chung có RLS.
- `npm run tenancy:audit`: rà RLS, quyền của vai trò ứng dụng, bất biến sổ cái và khóa ngoại chéo tenant.
- `tests/authz/` kiểm tra mọi route đã khai báo quyền (dựa vào `guardedBy`). `tests/tenancy/` kiểm tra cách ly dữ liệu giữa tenant, kể cả Trợ lý AI.
- Trước khi coi một thay đổi là xong: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

Cài đặt local và biến môi trường: [development.md](development.md).

---

## 14. Quyết định kiến trúc chính

| Quyết định | Lý do |
|---|---|
| Một app Next.js chứa cả UI và API | Đội nhỏ, một lần deploy. Route handler là lớp HTTP mỏng; nghiệp vụ nằm ở `src/server`, nên tách API ra sau này không phải viết lại |
| Sổ cái kho append-only, có trigger ở DB | Truy vết đầy đủ, sửa sai bằng bút toán mới. Chặn ở DB để không phụ thuộc kỷ luật của code |
| Serializable cho ghi tồn, kèm retry và idempotency | Đúng số liệu khi nhiều người thao tác cùng lúc; retry an toàn nhờ idempotency |
| Hoàn thành phiếu khám không trừ kho; quầy dược mới xuất kho | Bệnh nhân có thể không mua hoặc mua một phần thuốc trong toa |
| RLS + `app_begin` mỗi transaction, một pool chung | Cách ly tenant ở tầng DB, số kết nối không tăng theo số tenant |
| Proxy không tự khóa khi Ecosystem sập | Phòng khám đang khám bệnh không được dừng vì lỗi của hệ thống quản trị |
| Outbox cho đồng bộ patient-app | Không mất sự kiện, và lỗi mạng tới patient-api không làm hỏng nghiệp vụ |
| RBAC có chế độ `shadow` | Bật phân quyền dần dần: quan sát log "sẽ bị chặn" trước khi chặn thật |

Các quy tắc nghiệp vụ không được phá: [README.md](README.md) và `AGENTS.md`.
