---
title: 'Một tài khoản cho nhiều phòng khám (SSO) - thiết kế'
type: 'planning'
created: '2026-11-26'
status: 'đã duyệt (2026-11-26); bước 1-6 xong (2026-11-27)'
related: 'ecosystem-spike-t6-tai-khoan.md (phương án C), gop-tenant-id-ke-hoach.md'
---

# Một tài khoản cho nhiều phòng khám

## 1. Mục tiêu

Một người (ví dụ bác sĩ làm ở ba phòng khám) đăng nhập **một lần** bằng **một email và một mật khẩu**, thấy danh sách phòng khám mình thuộc về, chọn một nơi và vào thẳng `<slug>.<tên miền gốc>` của nơi đó mà không phải đăng nhập lại. Đổi sang phòng khám khác cũng không phải gõ lại mật khẩu. Áp dụng cho web và app mobile TH Clinic.

**Không thuộc phạm vi:**
- Xem gộp dữ liệu của nhiều phòng khám trên một màn hình. Mỗi lúc chỉ làm việc trong **một** phòng khám; dữ liệu vẫn cách ly bằng `tenant_id` và RLS như hiện nay.
- MFA cho nhân viên phòng khám (hiện chỉ có ở tài khoản nền tảng).
- App bệnh nhân (đăng nhập bằng OTP, tách riêng).

## 2. Hiện trạng (đã đọc code)

| | Ecosystem | TH Clinic |
|---|---|---|
| Danh tính | `tenant_users`: mỗi dòng là **một người trong một phòng khám**, mang luôn email và mật khẩu (argon2). Chỉ mục duy nhất là `(tenant_id, lower(email))`, nhưng code chặn trùng email **toàn hệ thống** khi tạo chủ (`tenants.service.ts`) và nhân viên (`staff.service.ts`, ghi chú "a login belongs to one clinic only"). | `doctor_accounts`: tên đăng nhập và mật khẩu (scrypt) **theo từng tenant**; `external_subject` trỏ tới `tenant_users.id`. |
| Đăng nhập | `POST /clinic/auth/login` tìm **một** dòng `tenant_users` theo email, trả JWT audience `tenant` (HS256, khóa `JWT_SECRET_TENANT`, 8 giờ). | Đăng nhập cục bộ tại tên miền của phòng khám, phiên `AuthSession` (access 15 phút, refresh 7 ngày; cookie web, Bearer mobile). |
| Đồng bộ | `GET /entitlement/staff` (khóa dịch vụ) trả nhân sự, vai trò, trạng thái. | `syncAccountWithEcosystem` ghi đè vai trò và khóa tài khoản đã liên kết lúc đăng nhập, làm mới phiên (bản chụp cũ hơn 10 phút) và khi mở màn Nhân viên. |

Kết luận: chặn chính là ở Ecosystem, nơi **danh tính và tư cách thành viên đang là một**. TH Clinic đã có sẵn nửa còn lại (liên kết `external_subject`, phiên cục bộ, đồng bộ vai trò và khóa).

## 3. Ý tưởng

Tách "**người**" khỏi "**người đó ở phòng khám nào**":

- **Người** (`people`, mới, ở Ecosystem): email duy nhất toàn hệ thống, mật khẩu, khóa khi sai nhiều lần. Đây là thứ để đăng nhập.
- **Thành viên** (`tenant_users`, giữ nguyên ý nghĩa nhưng bỏ email và mật khẩu): một người trong một phòng khám, kèm vai trò, chi nhánh, trạng thái. Một người có nhiều dòng thành viên.
- **Đăng nhập một lần** theo khuôn **OAuth 2.0 Authorization Code** (+ PKCE cho mobile): Ecosystem là nơi xác thực, TH Clinic của từng phòng khám là bên nhận. TH Clinic đổi mã lấy thông tin thành viên rồi tạo `AuthSession` cục bộ **qua đúng đường đăng nhập hiện có** (không có lối tắt quanh `AuthSession`, đúng ràng buộc của spike T6).

## 4. Mô hình dữ liệu

### Ecosystem

```
people (mới)
  id uuid PK
  email varchar(255) NOT NULL        -- UNIQUE (lower(email))
  password_hash text                 -- argon2; NULL khi chưa kích hoạt
  status  INVITED | ACTIVE | DISABLED
  failed_attempts int, locked_until timestamptz
  created_at timestamptz

tenant_users (đổi)
  + person_id uuid NOT NULL REFERENCES people(id)
  + UNIQUE (tenant_id, person_id)
  email, password_hash, failed_attempts, locked_until: thôi dùng (giữ một bản phát hành rồi xóa)
  status (INVITED|ACTIVE|DISABLED): giữ, nay là trạng thái THÀNH VIÊN ở phòng khám đó

sso_authorization_codes (mới)
  code_hash char(64) PK              -- sha256, mã gốc không lưu
  person_id, tenant_user_id, tenant_id
  redirect_uri text                  -- phải khớp tên miền đã đăng ký của phòng khám
  code_challenge text NULL           -- PKCE (mobile)
  expires_at timestamptz             -- tạo + 60 giây
  used_at timestamptz NULL
```

`people` là bảng nền tảng (giống `tenant_service_keys`): chỉ `app_platform` truy cập, không `app_tenant`.

**Chuyển dữ liệu:** vì code hiện đã bắt email duy nhất toàn hệ thống, mỗi `tenant_users` sinh đúng một `people` (chép email, `password_hash`, khóa). Migration kiểm tra không có email trùng trước khi chạy; có trùng thì dừng và in danh sách để xử lý tay.

### TH Clinic

Không thêm bảng. `doctor_accounts.external_subject` tiếp tục trỏ `tenant_users.id`, tức là **một thành viên**, không phải một người. Nhờ vậy vai trò, khóa và hạn ngạch vẫn tính theo từng phòng khám như hiện nay.

## 5. Luồng

### 5.1 Web: chọn phòng khám rồi vào

1. Người dùng mở trang chọn đơn vị ở web Ecosystem (ví dụ `id.<tên miền gốc>`), đăng nhập email và mật khẩu.
2. Ecosystem trả phiên **người** (JWT audience mới `person`, khóa riêng, 8 giờ) và danh sách thành viên đang `ACTIVE` ở phòng khám chưa lưu trữ, mỗi mục có tên phòng khám, slug, vai trò.
3. Người dùng bấm một phòng khám. Web Ecosystem chuyển trình duyệt tới `https://<slug>.<gốc>/api/auth/sso/start`.
4. TH Clinic tạo `state` ngẫu nhiên, lưu vào cookie `HttpOnly; Secure; SameSite=Lax` riêng cho tên miền đó (5 phút), rồi chuyển tới Ecosystem `GET /sso/authorize?tenant=<id>&redirect_uri=https://<slug>.<gốc>/api/auth/sso/callback&state=...`.
5. Ecosystem kiểm tra phiên người, kiểm tra người đó là thành viên `ACTIVE` của tenant, kiểm tra `redirect_uri` có tên miền thuộc tenant đó, rồi cấp mã dùng một lần (60 giây) và chuyển về `callback?code=...&state=...`.
6. TH Clinic so `state` với cookie, rồi gọi **máy chủ tới máy chủ** `POST /sso/token` của Ecosystem với `code`, `redirect_uri` và **khóa dịch vụ của chính tenant đó**. Ecosystem chỉ đổi mã khi tenant của khóa dịch vụ trùng tenant của mã, mã chưa dùng, chưa hết hạn, `redirect_uri` khớp. Trả `{ tenantUserId, email, displayName, roles, isOwner, status }`.
7. TH Clinic tìm `doctor_accounts` có `external_subject = tenantUserId` trong tenant hiện tại:
   - có và đang hoạt động: dùng tài khoản đó;
   - chưa có: tạo tài khoản mới ngay lúc này (xem quyết định 9.2), tên đăng nhập lấy từ phần trước `@` của email (thêm hậu tố số nếu trùng), mật khẩu cục bộ là giá trị ngẫu nhiên không dùng được, **tính vào hạn ngạch `max_users`**;
   - đã khóa: từ chối, báo "tài khoản đã bị khóa ở phòng khám này".
8. Áp vai trò bằng `applyEcosystemStaff` (đã có), tạo `AuthSession` bằng cùng hàm của đăng nhập thường, ghi audit `auth.sso_login`, đặt cookie, chuyển về trang chủ.

Đi thẳng vào `pk-a.<gốc>` khi chưa có phiên: trang đăng nhập có thêm nút **"Đăng nhập bằng tài khoản hệ thống"**, bắt đầu từ bước 4. Ô tên và mật khẩu cục bộ vẫn giữ (mục 6).

### 5.2 Đổi phòng khám

Menu tài khoản trong TH Clinic có **"Đổi đơn vị"**: mở trang chọn đơn vị của Ecosystem. Phiên người còn hạn nên không phải gõ mật khẩu; chọn nơi khác là đi lại từ bước 3. Phiên ở phòng khám cũ giữ nguyên (cookie theo từng tên miền), nên mở song song hai tab hai phòng khám được.

### 5.3 App mobile TH Clinic

1. Màn đăng nhập có lựa chọn "Tài khoản hệ thống": gõ email và mật khẩu, app gọi Ecosystem lấy phiên người và danh sách phòng khám.
2. Chọn phòng khám: app sinh `code_verifier` (PKCE), gọi `/sso/authorize` dạng API, nhận mã.
3. App gửi mã và `code_verifier` tới `https://<slug>.<gốc>/api/auth/mobile/sso`. TH Clinic đổi mã như bước 6 (kèm kiểm tra PKCE), trả access và refresh token như đăng nhập mobile hiện nay.
4. App lưu phiên người của Ecosystem (8 giờ) trong SecureStore và có màn chuyển đơn vị. **Đã làm (khác bản nháp):** mỗi lúc giữ một phiên phòng khám; đổi phòng khám thì thu hồi phiên cũ và lấy phiên mới bằng phiên người, không gõ lại mật khẩu (trong 8 giờ). Giữ nhiều phiên song song để chuyển tức thì thì để sau nếu cần.

### 5.4 Mời nhân sự

- Email **chưa có** trong `people`: như hiện nay (tạo người ở `INVITED`, liên kết mời đặt mật khẩu).
- Email **đã có** (người đó đang làm ở phòng khám khác): tạo thành viên `INVITED`; liên kết mời chỉ yêu cầu **đăng nhập rồi bấm chấp nhận**, không đặt lại mật khẩu. Phòng khám mời không biết người đó còn thuộc nơi nào khác.
- Chủ phòng khám mới mà email đã có: tương tự. Lúc chấp nhận, người đó gõ mật khẩu đang dùng (đã kiểm tra đúng), nên luồng cấp phát TH Clinic vẫn băm được mật khẩu đó cho tài khoản `admin`; không cần sửa `provision-server`. (Đã làm ở bước 2.)

## 6. Khi Ecosystem không với tới được

Giữ nguyên nguyên tắc đã chốt: **phòng khám vẫn đăng nhập và khám bệnh được**.
- Phiên TH Clinic đang có vẫn chạy bình thường (refresh không phụ thuộc Ecosystem; đồng bộ vai trò lỗi thì dùng bản chụp).
- Đăng nhập mới bằng SSO thì không được. Dự phòng là **đăng nhập cục bộ** bằng `tên@slug` và mật khẩu TH Clinic. Chủ phòng khám đặt mật khẩu cục bộ cho ai cần dùng dự phòng (đã có `reset-password`).

## 7. Bảo mật

| Rủi ro | Biện pháp |
|---|---|
| Lộ mã trong URL (lịch sử, log, Referer) | Mã dùng một lần, sống 60 giây, chỉ đổi được bằng khóa dịch vụ của **đúng** tenant, qua kênh máy chủ tới máy chủ. Trang callback đặt `Referrer-Policy: no-referrer` và chuyển hướng ngay. |
| Phòng khám A dùng mã của người dùng để vào phòng khám B | Mã gắn tenant và `redirect_uri`; Ecosystem từ chối đổi nếu khóa dịch vụ thuộc tenant khác. |
| Đăng nhập giả mạo (login CSRF: kẻ xấu gài phiên của mình vào trình duyệt nạn nhân) | `state` lưu trong cookie của TH Clinic và so khớp ở callback; luồng luôn bắt đầu từ TH Clinic (bước 4). |
| `redirect_uri` mở (chuyển hướng tùy ý) | Chỉ chấp nhận `https://<tên miền thuộc tenant>/api/auth/sso/callback`, tra từ slug của tenant. |
| Mã bị chặn trên mobile | PKCE (S256). |
| Không chia sẻ khóa ký | Không cần TH Clinic xác minh JWT của Ecosystem (rủi ro đã nêu ở spike T6): TH Clinic chỉ đổi mã qua API có khóa dịch vụ. |
| Người bị khóa vẫn dùng phiên cũ | Khóa **thành viên** ở một phòng khám: TH Clinic khóa tài khoản ở lần đồng bộ kế tiếp (đăng nhập, làm mới phiên khi bản chụp cũ hơn 10 phút, mở màn Nhân viên), nên trễ tối đa khoảng 10 phút. Khóa **người**: mọi thành viên coi như `DISABLED` trong `/entitlement/staff`, nên mọi phòng khám khóa theo cùng cơ chế. Muốn tức thì thì dùng kênh đẩy (cũng là giới hạn đã ghi ở spike T6). |
| Dò email qua màn đăng nhập | Giữ cách hiện tại: cùng một thông báo lỗi và cùng thời gian xử lý cho email không tồn tại (băm giả). |

Audit hai phía: Ecosystem ghi `sso.authorize`, `sso.token`, `sso.token_rejected`; TH Clinic ghi `auth.sso_login`, `auth.sso_rejected` (kèm lý do).

## 8. Kế hoạch triển khai

| Bước | Nội dung | Repo | Ước lượng |
|---|---|---|---|
| 1 | Bảng `people`, migration tách danh tính, đổi `clinic-auth` sang đăng nhập theo người; trả danh sách thành viên; chọn thành viên để lấy JWT `tenant` cho web Ecosystem như cũ | Ecosystem | 2–3 ngày |
| 2 | Bỏ chặn email toàn hệ thống khi mời nhân sự và tạo chủ; luồng chấp nhận lời mời cho người đã có tài khoản; sửa cấp phát TH Clinic cho chủ không có mật khẩu mới | Ecosystem, TH Clinic | 1–2 ngày |
| 3 | `/sso/authorize`, `/sso/token`, bảng mã, trang chọn đơn vị | Ecosystem | 2 ngày |
| 4 | `/api/auth/sso/start`, `/api/auth/sso/callback`, tạo tài khoản lúc vào lần đầu, nút đăng nhập hệ thống, menu "Đổi đơn vị" | TH Clinic | 1–2 ngày |
| 5 | Mobile: đăng nhập hệ thống, PKCE, nhiều phiên, chuyển đơn vị | TH Clinic | 2 ngày |
| 6 | Test bảo mật (mục 7) và đầu-cuối trên hai phòng khám thật | cả hai | 1–2 ngày |

Tổng khoảng **9–13 ngày công**. Ước lượng trước đó trong hội thoại ("vài ngày") là thấp: phần tách danh tính ở Ecosystem (bước 1–2) chưa được tính.

Thứ tự này cho phép phát hành từng phần: sau bước 2 hệ thống đã cho một email thuộc nhiều phòng khám (đăng nhập TH Clinic vẫn cục bộ); bước 3–4 thêm SSO web; bước 5 thêm mobile.

## 9. Cần chủ dự án quyết định

1. **Định danh đăng nhập chính** là email (của Ecosystem). `tên@slug` chỉ còn là đăng nhập dự phòng cục bộ. Đồng ý? (đề xuất: có)
2. **Lần đầu vào một phòng khám bằng SSO** mà chưa có tài khoản TH Clinic: tự tạo (tính hạn ngạch), hay bắt chủ phòng khám tạo hoặc liên kết trước? (đề xuất: tự tạo, vì người đó đã được phòng khám mời ở Ecosystem)
3. **Một người làm chủ nhiều phòng khám** được không? (đề xuất: được)
4. **Đăng nhập cục bộ** giữ cho mọi người hay chỉ chủ phòng khám? (đề xuất: giữ cho mọi người, nhưng tài khoản tạo qua SSO mặc định không có mật khẩu cục bộ đến khi chủ đặt)
5. **Trang chọn đơn vị** đặt ở web Ecosystem tại một tên miền riêng như `id.<gốc>` (đề xuất), hay ở một trang chung của TH Clinic?
6. Độ trễ khóa tối đa khoảng 10 phút (mục 7) có chấp nhận được không, hay cần kênh đẩy khóa tức thì ngay ở đợt này?

### Quyết định đã chốt (2026-11-26)

Theo đề xuất:
1. Email là định danh đăng nhập chính; `tên@slug` chỉ là đăng nhập cục bộ dự phòng.
2. Lần đầu vào một phòng khám bằng SSO thì tự tạo tài khoản TH Clinic, có tính hạn ngạch `max_users`.
3. Một người được làm chủ nhiều phòng khám.
4. Giữ đăng nhập cục bộ cho mọi người; tài khoản tạo qua SSO chưa có mật khẩu cục bộ cho đến khi chủ phòng khám đặt.
5. Trang chọn đơn vị đặt ở web Ecosystem, tên miền riêng `id.<gốc>`.
6. Chấp nhận độ trễ khóa tối đa khoảng 10 phút; chưa làm kênh đẩy khóa tức thì ở đợt này.

## 10. Tiêu chí nghiệm thu

- Một email là thành viên của hai phòng khám A và B: đăng nhập một lần, vào A, chuyển sang B không gõ lại mật khẩu; dữ liệu A không xuất hiện ở B và ngược lại.
- Mã đã dùng, mã hết hạn, mã của A đem đổi bằng khóa dịch vụ của B, `state` sai, `redirect_uri` lạ: đều bị từ chối và ghi audit.
- Khóa thành viên ở A: không vào được A qua SSO ngay lập tức; phiên A đang mở bị khóa trong vòng 10 phút; B không bị ảnh hưởng.
- Tắt Ecosystem: phiên đang mở vẫn làm việc được; đăng nhập cục bộ vẫn vào được.
- Mobile: hai phòng khám trong một app, chuyển qua lại không đăng nhập lại.
- Hồi quy: luồng đăng nhập cục bộ, cấp phát tenant, đồng bộ trạng thái tạm ngưng và toàn bộ test hiện có vẫn đạt.

## 11. Chưa xác minh

- Chưa đọc kỹ cách web Ecosystem lưu token (`apps/web/lib/api.ts` dùng `tokenStore`) nên chưa chốt phiên người lưu ở cookie hay bộ nhớ.
- Chưa kiểm tra việc chuyển dữ liệu khi `tenant_users` có dữ liệu thật trên production (số lượng, email trùng sót lại từ trước khi có kiểm tra).
- Ước lượng là đọc code mà ra, chưa tách task chi tiết.

## 12. Kết quả bước 6 (kiểm thử đầu-cuối)

`scripts/e2e/sso-e2e.sh` (cách chạy: `docs/development.md`) chạy 17 kịch bản qua HTTP thật giữa Ecosystem, dịch vụ cấp phát và TH Clinic; đạt 17/17. Hai lỗi thật đã được tìm ra và sửa:

1. **Leo thang đặc quyền (Ecosystem):** khi một NHÂN VIÊN chấp nhận lời mời vào phòng khám đã cấp phát, Ecosystem chạy lại cấp phát TH Clinic: mật khẩu tài khoản `admin` bị đặt thành mật khẩu của nhân viên, phiên của chủ bị thu hồi và khóa dịch vụ bị xoay (TH Clinic mất kết nối). Sửa: chỉ cấp phát khi người chấp nhận là chủ và phòng khám chưa được cấp phát; có test hồi quy.
2. **Khóa nhân viên không có hiệu lực ở database dùng chung (TH Clinic):** đồng bộ lúc đăng nhập/làm mới phiên đọc biến môi trường chung thay vì cấu hình của phòng khám, nên bị bỏ qua; nhân viên đã bị khóa bên Ecosystem vẫn làm mới được phiên. Sửa: dùng `tenantEnv()`; có test hồi quy (lỗi khi bỏ bản sửa).

Chưa kiểm thử: trình duyệt thật (các trang web chỉ được kiểm qua HTTP), app mobile trên thiết bị, HTTPS/tên miền thật, tải lớn.

