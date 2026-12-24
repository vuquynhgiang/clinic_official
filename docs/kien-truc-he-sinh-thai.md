# Kiến trúc hệ sinh thái TH Clinic

Tài liệu tổng hợp yêu cầu kiến trúc của toàn hệ thống: ba backend, các database, cách chúng nói chuyện với nhau và những quy tắc không được phá. Chi tiết từng phần nằm ở tài liệu gốc (dẫn link ở cuối mỗi mục). Khi tài liệu gốc và tài liệu này lệch nhau, **tài liệu gốc và code là chuẩn**.

Cập nhật: 27/11/2026. Nhánh TH Clinic: `tenant-id-spike`.

---

## 1. Tổng quan

```text
                       ┌──────────────────────────────┐
                       │  Web Super Admin (apps/web)  │
                       └──────────────┬───────────────┘
                                      │
┌─────────────────┐   entitlement,    ▼
│  Web TH Clinic  │   SSO, cấp phát, ┌──────────────────────┐     ┌──────────────┐
│  App mobile NV  ├──► TH Clinic ────► Ecosystem API         ├─────► DB medpharma │
└─────────────────┘   (Next.js)  ◄── │ (NestJS, apps/api)    │     └──────────────┘
                          │          └──────────▲───────────┘
                          │ DB phòng khám       │ GET /entitlement
                          ▼                     │
                   ┌──────────────┐     ┌───────┴──────────┐     ┌────────────┐
                   │ DB thclinic* │     │ patient-api      ├─────► DB patient │
                   └──────────────┘     │ (NestJS)         │     └────────────┘
                          │             └───────▲──────────┘
                          └── đẩy tóm tắt ──────┘
                                                ▲
                                     App bệnh nhân (Expo)
```

**Ba backend, ba loại database.** Ba backend không bao giờ đọc thẳng database của nhau. Mọi trao đổi đi qua API, xác thực bằng khóa dịch vụ hoặc token.

| Backend | Repo / thư mục | Vai trò | Cổng dev |
|---|---|---|---|
| **Ecosystem API** | `EcosystemClinic/apps/api` (NestJS 10) | Mặt phẳng điều khiển: phòng khám (tenant), gói cước, thuê bao, tài khoản nền tảng, SSO, danh mục dùng chung | 3000 |
| **TH Clinic** | repo này (Next.js 16, giao diện và API chung một app) | Mặt phẳng dữ liệu: bệnh nhân, khám, toa, kho, quầy dược, báo cáo, Trợ lý AI | 3020 |
| **patient-api** | `EcosystemClinic/apps/patient-api` (NestJS) | Danh tính bệnh nhân, liên kết hồ sơ, đồng ý chia sẻ, bản tóm tắt | 3003 |

Phụ trợ:
- **Dịch vụ cấp phát tenant**: `scripts/tenancy/provision-server.mjs`, cổng 4010. Chạy riêng vì cần quyền quản trị DB.
- **Redis**: Ecosystem dùng làm đệm và giới hạn tần suất.

| Giao diện | Công nghệ | Gọi tới |
|---|---|---|
| Web Super Admin (`EcosystemClinic/apps/web`) | Next.js 14 + antd 6 | Ecosystem API |
| Web TH Clinic | Next.js 16 + antd | TH Clinic |
| App mobile nhân viên (`apps/mobile`) | Expo 57 | TH Clinic |
| App bệnh nhân (`apps/patient-app`) | Expo 58 | patient-api |

---

## 2. Ranh giới trách nhiệm

| Bên | Sở hữu | Không được làm |
|---|---|---|
| **Ecosystem** | Tenant, slug và tên miền, gói cước (có phiên bản) và cờ tính năng, thuê bao và máy trạng thái, đối soát thanh toán, tài khoản nền tảng và MFA, danh tính người dùng SSO (`people`), danh mục dùng chung (thuốc Cục QLD), nhật ký nền tảng | Giữ dữ liệu lâm sàng hoặc kho của phòng khám |
| **TH Clinic** | Bệnh nhân, lịch hẹn, phòng chờ, lượt khám, toa, cận lâm sàng, kho và sổ cái, quầy dược, báo cáo, Trợ lý AI, cấu hình quy trình | Tự tính trạng thái thuê bao; ghi vào dữ liệu nền tảng; sửa danh mục dùng chung |
| **patient-api** | Tài khoản bệnh nhân (OTP), hồ sơ, chỉ mục khớp, liên kết, đồng ý, bản tóm tắt khám, toa, mua thuốc | Đọc DB Ecosystem; giữ bệnh án đầy đủ |

**Super Admin không có Trợ lý AI.** Trợ lý AI chỉ dành cho phòng khám, theo cờ gói `ALLOW_ASSISTANT`.

Nguồn: `_bmad-output/planning-artifacts/ecosystem-integration-giai-doan-1.md`.

---

## 3. Database

| Database | Backend | Vai trò kết nối | Ghi chú |
|---|---|---|---|
| `medpharma` | Ecosystem | `app_platform` (Super Admin), `app_tenant` (API phòng khám), `medpharma` (quản trị, chỉ để migrate) | RLS ở bảng phạm vi tenant; bảng nền tảng (`people`, `tenant_service_keys`…) chỉ `app_platform` truy cập |
| `patient` | patient-api | `app_patient`; quản trị chỉ để migrate | Tách hẳn để cách ly dữ liệu sức khỏe; có thể chuyển sang máy khác mà không đổi kiến trúc |
| DB phòng khám | TH Clinic | `thclinic_app` (ứng dụng, bị RLS), quản trị (migrate, cấp phát, đồng bộ danh mục) | Hai chế độ, xem mục 4 |

Môi trường dev:
- Ecosystem dùng một container Postgres. Cổng 5436 trỏ DB `medpharma`, cổng 5435 trỏ DB `patient`.
- TH Clinic dùng Postgres cổng 5433 với các DB `thclinic` (database riêng), `thclinic_shared_dev` (dùng chung), `thclinic_test` và `thclinic_tenancy_test` (test).

---

## 4. Nhiều phòng khám trong TH Clinic (multi-tenant)

### 4.1 Hai chế độ

| Chế độ | `TENANCY_MODE` | Mô tả |
|---|---|---|
| **Database dùng chung** (hướng chính) | `shared` | Nhiều phòng khám trong một database. Mọi bảng nghiệp vụ có `tenant_id` với RLS bật và FORCE. Tenant xác định theo tên miền. |
| **Database riêng** | không đặt | Một phòng khám một database. Mọi dòng mang tenant "nil". Cấu hình đọc từ `process.env`. |

### 4.2 Yêu cầu bắt buộc

- **Lược đồ:**
  - Mọi bảng nghiệp vụ có `tenant_id uuid NOT NULL DEFAULT app_tenant_default()` và chỉ mục `<bảng>_tenant_idx`.
  - Ràng buộc duy nhất trên giá trị nghiệp vụ là duy nhất theo `(tenant_id, …)`.
  - Bảng mới gọi `tenancy_adopt_table('ten_bang')` trong migration.
- **Không chạy `prisma migrate dev`.** Schema cố ý lệch DB ở chỉ mục duy nhất; viết migration tay.
- **Không dùng `delegate.upsert`** ở bảng có khóa theo tenant. Dùng `upsertBy` hoặc `allocateDailySequence` (`src/server/shared/upsert.ts`).
- **RLS nằm ngoài chuỗi migration.** `prisma/tenancy/enable-rls.sql` chỉ áp cho database dùng chung; nó tạo `thclinic_app`, policy `tenant_isolation`, `app_begin` và `provision_tenant`.
- **Mỗi truy vấn chạy trong ngữ cảnh tenant.** Ứng dụng gọi `app_begin(tenant)`. Ngoài ngữ cảnh thì báo lỗi to; không đặt tenant ở mức DB thì không thấy dòng nào.
- **Ngữ cảnh tenant:**
  - `src/proxy.ts` ánh xạ `Host` sang tenant. Host lạ hoặc tenant đã lưu trữ trả 404; tenant tạm ngưng vẫn vào được ở chế độ chỉ xem.
  - Proxy gắn header đã ký `x-tenant-ctx = <tenantId>.<HMAC>` và luôn xóa header client tự gửi.
  - AsyncLocalStorage đặt trên `globalThis` để mọi bundle của Next dùng chung.
- **Bảng dùng chung** (không `tenant_id`; ứng dụng **chỉ đọc**):
  - Danh mục: `provinces`, `wards`, `icd10_chapters`, `icd10_codes`, `national_drugs`, `national_drug_sync_state`.
  - Bảng điều khiển: `tenants`, `tenant_domains`.
- **Cấu hình theo tenant:**
  - Đọc qua `tenantEnv()`.
  - Khóa dịch vụ Ecosystem mã hóa AES-256-GCM bằng `TENANT_CONFIG_KEY`.
  - Bộ đệm trong tiến trình phải khóa theo tenant.
- **Kho tệp:** đường vật lý có tiền tố `storage_prefix` của tenant.
- **Đăng nhập cục bộ:**
  - Dạng `tên@slug` hoặc `tên@tên-miền`. Tài khoản đầu tiên của tenant là `admin@<slug>`.
  - Cookie phiên là host-only nên mỗi tên miền tự cô lập phiên.
- **Giới hạn tốc độ:** mặc định 3000 request API mỗi phút cho mỗi tenant (`TENANT_RATE_LIMIT_PER_MINUTE`).

### 4.3 Ranh giới tin cậy

RLS chặn lỗi code và truy vấn thiếu điều kiện. RLS **không** chặn được một ứng dụng đã bị chiếm quyền, vì ứng dụng tự chọn tenant qua `app_begin`. `provision_tenant` (SECURITY DEFINER) đã thu hồi khỏi vai trò ứng dụng.

### 4.4 Vận hành

| Việc | Công cụ |
|---|---|
| Rà soát an toàn (RLS, quyền, bất biến sổ cái, khóa ngoại chéo tenant) | `npm run tenancy:audit`; chạy sau mỗi lần migrate hoặc cấp tenant |
| Cấp, tạm ngưng, xuất, xóa tenant | `scripts/tenancy/tenant.mjs` |
| Chuyển một database riêng vào database dùng chung | `scripts/tenancy/migrate-tenant.mjs`; có diễn tập `--dry-run`, đối chiếu checksum và bất biến sổ cái, một transaction |
| Nạp ICD-10 dùng chung | `scripts/tenancy/icd10-import.mjs` (quản trị nền tảng) |
| Đồng bộ danh mục thuốc dùng chung | `scripts/tenancy/national-drugs-sync.mjs` |

Nguồn: `docs/data-model.md` (mục "Nhiều tenant"), `_bmad-output/planning-artifacts/gop-tenant-id-ke-hoach.md`.

---

## 5. Hợp đồng giữa các backend

### 5.1 Entitlement: TH Clinic và patient-api hỏi Ecosystem

`GET /entitlement`, header `x-service-key`. Kết quả gồm `tenantId`, `businessType`, `status`, `validUntil`, `flags`, `quotas` và `ttlSeconds` (300).

- **Cờ gói:** `ALLOW_SUBCLINICAL`, `ALLOW_E_INVOICE`, `ALLOW_MULTI_BRANCH`, `ALLOW_ASSISTANT`, `ALLOW_INVENTORY`, `ALLOW_MOBILE`, `ALLOW_PATIENT_APP`. Tính năng nằm sẵn trong gói; không có cơ chế ghi đè cờ riêng cho từng tenant.
- **Quyền hiệu lực** bằng quyền theo vai trò giao với cờ gói. Thiếu cờ thì trả `403 ERR_PLAN_UPGRADE_REQUIRED`.
- **Nguyên tắc không tự khóa:**
  - Không gọi được Ecosystem thì dùng bản đệm gần nhất còn hạn.
  - Hết hạn đệm mà vẫn không gọi được thì **giữ chế độ hiện tại** và cảnh báo vận hành. Không khóa phòng khám đang khám bệnh.
- **Chỉ tin `status` do Ecosystem trả về.** Không tự tính trạng thái từ `validUntil`.

### 5.2 Cấp phát và trạng thái: Ecosystem gọi TH Clinic

Dịch vụ `provision-server.mjs`, Bearer token `PROVISION_TOKEN` (ít nhất 32 ký tự).

- **`POST /provision`** (idempotent): tạo tenant, tên miền `<slug>.<TH_CLINIC_BASE_DOMAIN>`, tài khoản chủ `admin`, và khóa dịch vụ (mã hóa trong `tenants`).
  - Mật khẩu được băm sẵn theo định dạng scrypt của TH Clinic, không đi qua mạng ở dạng rõ.
  - Tên miền thuộc tenant khác trả 409.
- **`POST /status`:** `TRIAL`/`ACTIVE`/`GRACE_PERIOD` chuyển thành `ACTIVE`; `SUSPENDED` giữ nguyên; `ARCHIVED` giữ nguyên (ADR D48 của EcosystemClinic).
  - Tenant tạm ngưng vẫn vào được nhưng chỉ xem: proxy chặn mọi API ghi, kể cả khi không hỏi được Ecosystem. Tenant đã lưu trữ thì proxy trả 404. Dữ liệu giữ nguyên.
  - Job hằng ngày đối soát lại nếu lần đẩy trước lỗi.

Máy trạng thái thuê bao do admin thao tác thủ công, bắt buộc ghi lý do:

```text
TRIAL → ACTIVE | GRACE_PERIOD;  ACTIVE → GRACE_PERIOD;  GRACE_PERIOD → ACTIVE | SUSPENDED
SUSPENDED → ACTIVE | ARCHIVED;  ARCHIVED → ACTIVE
```

### 5.3 Đăng nhập một lần (SSO), một tài khoản cho nhiều phòng khám

- **Danh tính:**
  - Ecosystem tách **người** (`people`: email duy nhất toàn hệ thống, mật khẩu argon2) khỏi **thành viên** (`tenant_users`: người đó ở phòng khám nào, vai trò gì).
  - TH Clinic: `doctor_accounts.external_subject` trỏ tới `tenant_users.id`, tức là một thành viên.
- **Luồng:** OAuth 2.0 Authorization Code, thêm PKCE (S256) cho mobile.
  1. Luồng luôn bắt đầu từ TH Clinic (`/api/auth/sso/start`).
  2. Trang chọn phòng khám đặt ở Ecosystem (`id.<tên miền gốc>`). Token "người" sống 8 giờ.
  3. TH Clinic đổi mã ở `/sso/token` bằng khóa dịch vụ của **đúng** tenant.
  4. Phiên cục bộ được tạo qua `startSession`, cũng là đường đăng nhập duy nhất.
- **Bảo mật:**
  - Mã dùng một lần, sống 60 giây, gắn với tenant và `redirect_uri`.
  - `state` đặt trong cookie để chống login CSRF.
  - `redirect_uri` chỉ nhận `https://<tên miền của tenant>/api/auth/sso/callback`.
  - Trang callback đặt `Referrer-Policy: no-referrer`.
- **Lần đầu vào một phòng khám bằng SSO** thì tự tạo tài khoản TH Clinic, tính vào hạn ngạch `max_users`.
- **Khi Ecosystem sập:** phiên đang có vẫn chạy. Đăng nhập mới dùng dự phòng cục bộ `tên@slug`.
- **Khóa tài khoản** có hiệu lực trễ tối đa khoảng 10 phút, ở lần đồng bộ kế tiếp.

Nguồn: `_bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md`.

### 5.4 Nhân sự và vai trò

- `GET /entitlement/staff` (khóa dịch vụ) trả nhân sự, vai trò và trạng thái.
- TH Clinic ghi đè vai trò và trạng thái khóa của tài khoản đã liên kết vào các thời điểm:
  - lúc đăng nhập;
  - lúc làm mới phiên, nếu bản chụp cũ hơn 10 phút;
  - lúc mở màn Nhân viên.
- Không gọi được Ecosystem thì dùng bản vai trò đã lưu; không hạ quyền đột ngột.

### 5.5 Danh mục thuốc dùng chung (Cục QLD)

1. Super Admin nạp file CSV ở `/admin/drug-import`. Có bước xem trước số dòng thêm mới, thay đổi và lỗi; khớp theo số đăng ký; có audit. Dữ liệu lưu ở `drug_catalog`.
2. TH Clinic kéo thay đổi bằng `GET /catalog/drugs/changes?after=<con trỏ>`, lưu vào bản sao chỉ đọc `national_drugs`.
   - Kích hoạt bằng lệnh `national-drugs-sync.mjs` (khóa dịch vụ), hoặc nút **"Đồng bộ ngay"** ở Super Admin: Ecosystem gọi `POST /national-drugs/sync` của dịch vụ cấp phát, dịch vụ này kéo về bằng token cấp phát.
   - Khóa tư vấn ở database chặn hai lần đồng bộ chạy chồng (lần sau trả 409).
   - Con trỏ là `updated_at|id`, giữ đủ độ chính xác micro giây.
   - Mỗi trang ghi trong một transaction.
3. Thuốc của phòng khám **liên kết** qua `medicines.national_drug_id`, không chép dữ liệu.
   - Giá, tồn kho và quy cách bán vẫn riêng từng phòng khám.
   - Nhập danh mục bằng file thì tự liên kết khi số đăng ký khớp.

Nguồn: `_bmad-output/planning-artifacts/danh-muc-thuoc-dung-chung-thiet-ke.md`.

### 5.6 App bệnh nhân

- **Quyền riêng tư theo hai bước:**
  - Trước khi bệnh nhân xác nhận, patient-api chỉ nhận **chỉ mục khớp**: băm số điện thoại, tên che bớt, năm sinh.
  - Sau khi xác nhận, phòng khám mới đẩy lịch sử: lần khám, toa, lần mua thuốc. Bệnh nhân thu hồi đồng ý được.
- **Khi hoàn thành phiếu khám:** TH Clinic đẩy sự kiện VISIT. App hỏi phiếu mới mỗi 30 giây khi đang mở.
- **Đăng nhập** bằng OTP qua SMS, tách hẳn khỏi đăng nhập nhân viên.
- **Tính năng người thân đang tắt** (`RELATIVES_ENABLED = false`).

Nguồn: `docs/patient-app-giai-doan-1.md`.

---

## 6. Quy tắc nghiệp vụ không được phá (TH Clinic)

1. **Sổ cái kho append-only.**
   - Mọi biến động tồn đi qua `inventory_ledger` bằng `postLedgerEntryInTransaction`.
   - Trigger database chặn `UPDATE`/`DELETE`.
   - Không ghi thẳng `stock_by_location`.
   - Ghi sổ cái và cập nhật số dư nằm trong cùng một transaction.
   - Sửa sai bằng bút toán mới (điều chỉnh hoặc correction).
2. **Tồn không âm:** câu lệnh cập nhật có điều kiện, kèm CHECK ở database.
3. **FEFO** theo thứ tự: hạn dùng sớm nhất, ngày nhập sớm nhất, số lô, vị trí, id. Kiểm tra đủ tồn trước khi ghi.
4. **Hoàn thành phiếu khám** chỉ chốt phiếu và toa (cấp mã đơn quốc gia). **Không trừ kho, không tính tiền thuốc.**
   - Quầy dược (`pharmacy.dispense`) bán thuốc: xuất kho FEFO và thu tiền trong một transaction Serializable. Bán một phần được.
   - Hủy phiếu bán thì hoàn kho bằng bút toán `NHAP` mới, đúng lô và vị trí đã xuất.
5. **Mọi thao tác ghi có thể retry phải idempotent:** idempotency key cộng hash của request, dùng `withTransactionRetry`.
6. **Mã phiếu** dạng `<prefix><ddMMyy>-<NNN>` do backend cấp trong transaction.
7. **Ngày giờ:**
   - Thời điểm lưu `timestamptz` UTC.
   - Ngày lịch lưu `@db.Date` và truyền dạng `YYYY-MM-DD`.
   - "Hôm nay" do backend xác định theo `Asia/Ho_Chi_Minh` (`src/shared/clinic-date.ts`).
8. **Thuốc hoặc vị trí ngừng dùng** chặn mọi ghi sổ cái mới. Ngoại lệ: bước đảo của correction và bước hoàn kho.
9. **Không lưu dữ liệu tính lại được** song song với nguồn của nó.

Nguồn: `AGENTS.md`, `docs/inventory.md`, `docs/clinical.md`, `docs/architecture.md`.

---

## 7. Phân quyền

- **Nền tảng (Ecosystem):**
  - `SUPER_ADMIN`: gói cước, tenant, thanh toán, danh mục thuốc dùng chung.
  - `ACCOUNTANT`: xem tenant, xác nhận thanh toán.
  - Cả hai có MFA.
- **Phòng khám:** vai trò `OWNER`, `MANAGER`, `RECEPTIONIST`, `DOCTOR`, `TECHNICIAN`, `CASHIER`, `PHARMACIST`, `STOREKEEPER`. Quyền đặt tên dạng `<đối tượng>.<hành động>`, ví dụ `visit.complete`, `catalog.manage`, `stock.cost.view`.
- **Nguyên tắc:**
  - Backend là nơi quyết định. UI ẩn hoặc hiện chỉ để tiện.
  - Mỗi route khai báo quyền qua `guardRoute`. Route chưa khai báo quyền thì test thất bại.
  - Quyền hiệu lực bằng vai trò giao với cờ gói.

Nguồn: `_bmad-output/planning-artifacts/rbac-spec.md`.

---

## 8. Trợ lý AI

- Chỉ chạy khi gói có `ALLOW_ASSISTANT` và tenant bật trợ lý. LLM là Gemini.
- **Không ghi được vào kho.** Trợ lý chỉ tạo `assistant_drafts`. Người dùng bấm Xác nhận thì mới tạo phiếu kho qua đúng service hiện có.
- Quyền kiểm tra trước mỗi lần gọi tool, dựa trên danh tính từ phiên phía server. Mọi lần gọi đều ghi `audit_events`.
- Cách ly theo tenant: đã có test riêng (`tests/tenancy/assistant-isolation.test.ts`).

Nguồn: `docs/assistant.md`.

---

## 9. Bảo mật: tóm tắt yêu cầu

| Chủ đề | Yêu cầu |
|---|---|
| Khóa dịch vụ | Ecosystem chỉ lưu bản băm. TH Clinic lưu bản mã hóa AES-256-GCM theo tenant. |
| Mật khẩu | TH Clinic dùng scrypt; Ecosystem dùng argon2. Mật khẩu không truyền dạng rõ giữa các backend. |
| Phiên TH Clinic | Database chỉ lưu SHA-256 của token. Cookie `HttpOnly`, `SameSite=Lax`, host-only, thêm `Secure` ở production. Đổi mật khẩu thu hồi các phiên khác. |
| Cách ly dữ liệu | RLS với FORCE ở TH Clinic và Ecosystem. Database bệnh nhân tách riêng. Không đọc chéo database. |
| Danh mục dùng chung | Vai trò ứng dụng chỉ đọc. `tenancy:audit` báo lỗi nếu quyền ghi bị cấp lại. |
| Header tenant | Ký HMAC. Header client tự gửi bị xóa. |
| Nhật ký | TH Clinic ghi `audit_events`; Ecosystem ghi `platform_audit_logs`. SSO ghi audit ở cả hai phía. |

---

## 10. Kiểm thử và cổng chất lượng

- **TH Clinic:** chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:shared` và `npm run build`.
  - Test integration chạy trên PostgreSQL thật, không mock DB.
  - `npm test` dùng `thclinic_test`; test nhiều tenant dựng riêng `thclinic_tenancy_test`.
  - `test:shared` chạy lại bộ test cũ trên database dùng chung có RLS.
- **Ecosystem:** `npm test` trong `apps/api` và `apps/patient-api`. Database test phải có chữ `test` trong tên.
- **Cổng hồi quy:** story mới phải giữ được luồng nghiệm thu của các story đã `done`. Tối thiểu: đăng nhập → trang chủ → mở route phòng khám → đăng xuất → đăng nhập lại.

---

## 11. Trạng thái và việc còn mở

| Hạng mục | Trạng thái |
|---|---|
| Lược đồ `tenant_id` + RLS, định tuyến theo tên miền, cấu hình theo tenant, vận hành (bước 1–7) | Đã làm trên nhánh `tenant-id-spike` |
| Cấp phát tenant từ Ecosystem, đồng bộ tạm ngưng | Đã làm |
| SSO nhiều phòng khám (bước 1–6) | Đã làm |
| App bệnh nhân M0–M4 | Đã làm; push thật (Expo Push) chưa làm |
| Danh mục thuốc dùng chung (nạp, đồng bộ, tra cứu, liên kết) | Đã làm, có nút **"Đồng bộ ngay"** ở Super Admin (database dùng chung); **chưa có lịch chạy tự động** và **chưa có liên kết hàng loạt** cho thuốc cũ |
| Danh mục Cục QLD đầy đủ | Mới nạp 50 thuốc mẫu |
| Khóa tài khoản tức thì (kênh đẩy) | Chưa làm; chấp nhận trễ khoảng 10 phút |
| Thống kê bệnh nhân cho Super Admin | Chưa có; cần API tổng hợp ở patient-api, không nối thẳng DB |
| Phiên bản hóa phiếu khám (Story 3.5) | Backlog |
| AppSheet/Google Sheets | Vẫn là nguồn dữ liệu production cho tới khi từng giai đoạn được nghiệm thu; Web chưa ghi song song |

---

## 12. Tài liệu gốc

| Chủ đề | Tài liệu |
|---|---|
| Stack, phân lớp, transaction, idempotency | `docs/architecture.md` |
| Bảng, ràng buộc, nhiều tenant | `docs/data-model.md` |
| Kho, sổ cái, luồng màn hình | `docs/inventory.md`, `docs/inventory-flows.md` |
| Lâm sàng | `docs/clinical.md` |
| API | `docs/api.md` |
| Trợ lý AI | `docs/assistant.md` |
| App bệnh nhân | `docs/patient-app-giai-doan-1.md` |
| Tích hợp Ecosystem | `_bmad-output/planning-artifacts/ecosystem-integration-giai-doan-1.md` |
| Gộp `tenant_id` | `_bmad-output/planning-artifacts/gop-tenant-id-ke-hoach.md` |
| SSO | `_bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md` |
| Phân quyền | `_bmad-output/planning-artifacts/rbac-spec.md` |
| Danh mục thuốc dùng chung | `_bmad-output/planning-artifacts/danh-muc-thuoc-dung-chung-thiet-ke.md` |
| Hệ thống cũ và quy tắc migrate | `thclinic.md` |
