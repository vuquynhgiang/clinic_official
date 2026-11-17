# App bệnh nhân: thiết kế giai đoạn 1 (chỉ xem và nhắc)

Trạng thái: **đề xuất, chưa triển khai**. Tài liệu này chốt phạm vi, kiến trúc, mô hình dữ liệu, API và các bước làm cho giai đoạn 1 của app dành cho bệnh nhân, để bệnh nhân quản lý toa thuốc của mình và người thân, biết mình đã khám hay mua thuốc ở những đơn vị nào.

## 1. Quyết định đã chốt

| # | Quyết định |
|---|---|
| 1 | Bệnh nhân đăng ký bằng **số điện thoại + OTP**. |
| 2 | App thuộc về bệnh nhân. Đơn vị nào trong hệ sinh thái (Ecosystem) có hồ sơ khớp số điện thoại thì hồ sơ đó hiện lên app, qua **bước xác nhận một chạm**. |
| 3 | Giai đoạn 1 chỉ **xem và nhắc**. Chưa có đặt thuốc, thanh toán, đặt lịch, tư vấn từ xa. |
| 4 | Dữ liệu trong app **thuộc về bệnh nhân**: họ xem, thu hồi quyền, xóa tài khoản. Phòng khám chỉ nhận phần bệnh nhân cho phép. |
| 5 | Chiều ngược lại: khi phòng khám nhập số điện thoại của người đã có app, hệ thống **gợi ý đồng bộ**, nhưng chỉ lấy thông tin **sau khi bệnh nhân đồng ý**. |

## 2. Phạm vi giai đoạn 1

**Trong phạm vi**
- Đăng ký, đăng nhập OTP; nhiều hồ sơ trong một tài khoản (bản thân và người thân do mình giám hộ).
- Tự nhận diện hồ sơ ở các đơn vị theo số điện thoại; xác nhận một chạm ("Đây là tôi" / "Đây là người thân của tôi").
- Xem lịch sử theo thời gian: đã khám ở đâu, bác sĩ, kết luận, hẹn tái khám; đã mua thuốc ở đâu, thuốc gì, số lượng.
- Xem toa thuốc: thuốc, liều theo buổi, trước/sau ăn, số ngày, số lượng, mã đơn thuốc quốc gia (kèm QR để xuất trình).
- Nhắc uống thuốc và nhắc tái khám.
- Quản lý đồng ý chia sẻ theo từng đơn vị, thu hồi, xóa tài khoản.
- Phía phòng khám: gợi ý và lấy thông tin từ app khi tạo hồ sơ (có bệnh nhân đồng ý).

**Ngoài phạm vi (để giai đoạn sau)**
- Đặt thuốc, thanh toán, đặt lịch khám, tư vấn từ xa.
- Hình ảnh và kết quả cận lâm sàng, đơn vị ngoài hệ sinh thái.
- Người thân tự có tài khoản riêng và chia sẻ qua lại giữa các tài khoản.
- Đổi số điện thoại giữ nguyên hồ sơ đã liên kết.
- Tiền thuốc/chi phí (mặc định chưa đưa vào dữ liệu đồng bộ).

## 3. Kiến trúc

**Quyết định: tách dịch vụ riêng cho bệnh nhân** (`patient-api`, cơ sở dữ liệu riêng), nằm trong cùng monorepo với Ecosystem. Lý do: bệnh nhân là loại người dùng thứ ba (không thuộc quản trị nền tảng, cũng không thuộc phòng khám nào), dữ liệu sức khỏe cần cách ly để không có đường truy cập chéo, và cách đăng nhập (OTP), mức tải, chi phí đều khác nhân viên.

```
App bệnh nhân (Expo) ──► patient-api (DB riêng) ◄── TH Clinic (từng phòng khám, khóa dịch vụ)
                          │ tài khoản, hồ sơ, liên kết,           │ chỉ đẩy dữ liệu khi có liên kết
                          │ đồng ý, bản tóm tắt, nhắc             │ và bệnh nhân đồng ý
                          ▼
                 Ecosystem API (kiểm tra khóa dịch vụ, cờ gói; không dùng chung bảng)
```

- **patient-api là trục nhận diện bệnh nhân**: tài khoản, hồ sơ, liên kết, đồng ý, bản tóm tắt.
- **Ecosystem vẫn là nơi quản lý phòng khám (tenant), gói cước và khóa dịch vụ.** patient-api không đọc DB của Ecosystem; nó gọi `GET /entitlement` của Ecosystem kèm đúng khóa dịch vụ mà TH Clinic gửi (header `x-service-key`), nhận về `tenantId` và cờ gói, rồi lưu đệm theo `ttlSeconds` (hiện 300 giây). Khóa bị thu hồi thì mất hiệu lực sau tối đa một chu kỳ đệm. Cờ gói mới `ALLOW_PATIENT_APP` quyết định phòng khám có được dùng tính năng này không.
- **Dữ liệu y tế gốc vẫn nằm ở từng phòng khám.** patient-api chỉ giữ **bản tóm tắt** (lần khám, toa, lần mua thuốc) của những hồ sơ đã được bệnh nhân xác nhận liên kết, không giữ toàn bộ bệnh án. Tên phòng khám và chi nhánh đi kèm sự kiện (do TH Clinic gửi), nên patient-api không cần thêm API tra tên.
- **Tối thiểu dữ liệu:** trước khi bệnh nhân xác nhận, patient-api chỉ nhận **chỉ mục khớp** (băm số điện thoại, tên che bớt, năm sinh), không nhận nội dung khám hay toa. Sau khi xác nhận mới yêu cầu phòng khám đẩy lịch sử (đồng bộ bù) và các sự kiện về sau.
- **App bệnh nhân là ứng dụng riêng** (gói Expo mới, ví dụ `apps/patient-app` trong repo TH Clinic), gọi patient-api. Không gọi thẳng API TH Clinic và không dùng chung đăng nhập với nhân viên. Một người vừa là nhân viên vừa là bệnh nhân vẫn có hai danh tính tách biệt, chỉ trùng số điện thoại.

### Cấu trúc code (đã đối chiếu với Ecosystem hiện có)

Ecosystem là monorepo npm workspaces (`apps/api` NestJS, `apps/web` Next.js, `packages/shared`), có hai vai trò DB (`app_platform`, `app_tenant`) và hai khóa JWT. Khóa dịch vụ nằm ở bảng `tenant_service_keys` (băm SHA-256, mỗi khóa gắn một tenant, có thể thu hồi). Các endpoint `/entitlement*` là `@Public` với guard JWT và tự kiểm tra khóa dịch vụ trong controller.

Thêm vào monorepo đó:
- `apps/patient-api` (NestJS, cùng phong cách `apps/api`), dùng chung `@medpharma/shared`.
- **Database riêng** `patient` trên cùng máy chủ Postgres (khác database, vai trò `app_patient`, migration riêng bằng node-pg-migrate trong `apps/patient-api/migrations`). Compose hiện chỉ tạo database `medpharma`, nên cần script tạo database và vai trò một lần (`scripts/create-patient-db.js`).
- Biến môi trường riêng: `DATABASE_URL_PATIENT`, `JWT_SECRET_PATIENT`, `PHONE_HASH_PEPPER` (khóa HMAC cho băm số điện thoại), `ECOSYSTEM_URL`, cấu hình nhà cung cấp OTP.
- Cổng dev gợi ý: patient-api 3003 (Ecosystem api 3000/3002, web 3001).
- Giai đoạn đầu có thể chạy chung một máy với Ecosystem; khi tải lớn thì tách máy mà không phải đổi kiến trúc.
- Nhắc uống thuốc là **thông báo cục bộ trên máy** sinh từ toa đã đồng bộ (chạy cả khi mất mạng, không cần máy chủ đẩy từng lượt nhắc). Máy chủ chỉ đẩy thông báo cho các sự kiện hiếm như yêu cầu lấy thông tin từ phòng khám.

## 4. Luồng nghiệp vụ

### 4.1 Bệnh nhân đăng ký và nhận hồ sơ
1. Nhập số điện thoại, nhận OTP, xác thực. Tạo tài khoản (nếu chưa có) và hồ sơ "Bản thân".
2. patient-api tìm trong chỉ mục các hồ sơ phòng khám có băm số điện thoại trùng.
3. App liệt kê **hồ sơ gợi ý đã che bớt** ("N*** V*** A · sinh 1990 · Phòng khám X").
4. Bệnh nhân chọn "Đây là tôi" (gắn vào hồ sơ bản thân) hoặc "Đây là người thân" (tạo hồ sơ người thân và gắn vào đó), hoặc "Không phải". Chỉ khi xác nhận mới hiện chi tiết.
5. patient-api báo phòng khám có liên kết mới; phòng khám đẩy lịch sử và các sự kiện về sau. Mỗi liên kết có đồng ý chia sẻ mặc định cho toàn bộ tóm tắt của đơn vị đó, thu hồi được bất cứ lúc nào.

Lý do cần bước xác nhận: một số điện thoại thường dùng chung nhiều người (phụ huynh để số cho con và ông bà), và số điện thoại có thể đổi chủ.

### 4.2 Phòng khám gợi ý đồng bộ khi tạo hồ sơ
1. Lễ tân nhập số điện thoại ở màn Tạo hồ sơ → nút "Lấy thông tin từ app".
2. TH Clinic gọi patient-api tạo **yêu cầu lấy thông tin** (hạn 10 phút). Dù số đã đăng ký hay chưa, phòng khám đều thấy cùng một thông báo "Đã gửi yêu cầu, chờ bệnh nhân phản hồi" để không dò ra ai dùng app.
3. Bệnh nhân (nếu có app) nhận thông báo "Phòng khám X xin thông tin để tạo hồ sơ", chọn các trường cho phép (họ tên, ngày sinh, giới tính, địa chỉ, dị ứng) và đồng ý hoặc từ chối.
4. Đồng ý: TH Clinic nhận dữ liệu, điền sẵn vào form. **Không ghi đè tự động:** nếu hồ sơ phòng khám đã có và khác, hiện từng trường để nhân viên chọn giữ bản nào (bản phòng khám đã được nhân viên kiểm tra, bản app do bệnh nhân tự khai).
5. Hết hạn hoặc từ chối: lễ tân thấy "Không có phản hồi" và nhập tay như hiện nay.
6. Ghi nhật ký (audit) ở cả hai phía; giới hạn số yêu cầu mỗi phòng khám mỗi phút để chống dò.

### 4.3 Nhắc uống thuốc
- Sinh từ toa đã đồng bộ: mỗi buổi có liều trong lịch thì nhắc vào giờ buổi đó. Mặc định Sáng 07:00, Trưa 12:00, Chiều 17:00, Tối 20:00; bệnh nhân chỉnh giờ cho từng buổi. Quan hệ bữa ăn (trước/sau ăn) điều chỉnh giờ nhắc và hiện trong nội dung nhắc.
- Số ngày kết thúc theo `days` của dòng toa. Ngày bắt đầu mặc định là ngày kê toa, bệnh nhân đổi được ("Bắt đầu từ hôm nay").
- Nhắc tái khám lấy từ ngày hẹn của lần khám.
- Nội dung thông báo trên màn hình khóa mặc định **không ghi tên thuốc** ("Đến giờ uống thuốc buổi sáng của Bé An"); bật hiện tên thuốc là tùy chọn của bệnh nhân.
- Nhắc chỉ lấy đúng từ toa đã chốt, không tự suy diễn liều. Dòng toa không có liều cấu trúc thì chỉ hiện trong danh sách toa, không sinh nhắc.

## 5. Mô hình dữ liệu (`patient-api`, database riêng)

| Bảng | Nội dung chính |
|---|---|
| `patient_accounts` | `id`, `phone_e164` (duy nhất), `phone_hash`, trạng thái, `created_at`, `last_login_at` |
| `patient_otps` | `phone_hash`, `code_hash`, `expires_at`, `attempts`, `purpose`; giới hạn tần suất |
| `patient_sessions` | refresh token băm, thiết bị, hạn |
| `patient_devices` | token đẩy thông báo của từng thiết bị |
| `patient_profiles` | `account_id`, `relation` (SELF / DEPENDENT), họ tên, ngày sinh, giới tính, địa chỉ, dị ứng và bệnh nền (bệnh nhân tự khai) |
| `patient_record_candidates` | `tenant_id`, `external_patient_id`, `phone_hash`, tên che bớt, năm sinh, `updated_at` (chỉ mục khớp, chưa có nội dung y tế) |
| `patient_links` | `profile_id`, `tenant_id`, `external_patient_id`, trạng thái (LINKED / REVOKED), `confirmed_at` |
| `patient_consents` | theo liên kết: phạm vi (tóm tắt khám, toa, lần mua), `granted_at`, `revoked_at` |
| `patient_health_events` | `tenant_id`, `link_id`, loại (VISIT / PRESCRIPTION / PURCHASE / PURCHASE_VOID), `external_id`, `version`, `occurred_at`, nội dung (JSON có phiên bản, mã hóa lưu trữ); duy nhất theo (tenant, loại, external_id, version) để idempotent |
| `patient_lookup_requests` | `tenant_id`, `phone_hash`, người yêu cầu, trạng thái (PENDING / APPROVED / DENIED / EXPIRED), `expires_at`, các trường được duyệt, nội dung mã hóa, xóa sau khi phòng khám nhận |
| `patient_audit` | mọi truy cập, đồng ý, thu hồi, yêu cầu lấy thông tin |

Số điện thoại băm bằng **HMAC với khóa bí mật phía máy chủ** (không băm trần, vì không gian số điện thoại nhỏ dễ dò ngược). Số điện thoại chuẩn hóa dùng cùng quy tắc `phoneNormalized` của TH Clinic để hai bên khớp nhau.

## 6. Nội dung các sự kiện từ TH Clinic

- **VISIT** (khi phiếu khám chuyển CONFIRMED): ngày khám, tên phòng khám và chi nhánh, bác sĩ, chẩn đoán (văn bản và ICD-10), kết luận, ngày hẹn tái khám.
- **PRESCRIPTION** (cùng lúc): các dòng toa: tên thuốc, hoạt chất, liều theo buổi, quan hệ bữa ăn, số ngày, số lượng, đơn vị, cách dùng, mã đơn thuốc quốc gia.
- **PURCHASE** (khi quầy dược bán thuốc): mã phiếu bán, ngày giờ, đơn vị bán, từng dòng thuốc, số lượng, đơn vị. **Tiền chưa đưa vào giai đoạn 1.**
- **PURCHASE_VOID** (khi hủy phiếu bán): đánh dấu phiếu mua đã hủy.
- Không gửi ghi chú nội bộ, giá vốn, hình ảnh cận lâm sàng, thông tin nhân viên ngoài tên bác sĩ.

## 7. API

**API bệnh nhân (app → patient-api)**
- `POST /patient/auth/request-otp`, `POST /patient/auth/verify-otp`, `POST /patient/auth/refresh`, `POST /patient/auth/logout`
- `GET/POST/PATCH /patient/profiles` (bản thân và người thân)
- `GET /patient/link-candidates`, `POST /patient/links` (xác nhận), `DELETE /patient/links/:id` (thu hồi)
- `GET /patient/timeline?profileId=`, `GET /patient/prescriptions/:id`, `GET /patient/clinics`
- `GET/PATCH /patient/reminder-settings`, `POST /patient/devices`
- `GET /patient/lookup-requests` (đang chờ), `POST /patient/lookup-requests/:id/respond`
- `DELETE /patient/account` (xóa tài khoản và toàn bộ dữ liệu liên quan)

**API dịch vụ (TH Clinic → patient-api, header `x-service-key` là khóa dịch vụ của tenant, patient-api xác thực qua `GET /entitlement` của Ecosystem)**
- `PUT /service/patient-index` (cập nhật hàng loạt chỉ mục khớp)
- `POST /service/patient-events` (đẩy sự kiện, idempotent)
- `GET /service/patient-links?since=` (liên kết mới hoặc bị thu hồi)
- `POST /service/lookup-requests`, `GET /service/lookup-requests/:id`

## 8. Thay đổi phía TH Clinic

- Cờ cấu hình "Kết nối app bệnh nhân" (cần kết nối Ecosystem và gói có cờ `ALLOW_PATIENT_APP`); mặc định tắt.
- Bảng hàng đợi gửi (`patient_app_outbox`): mỗi sự kiện lưu cùng transaction với nghiệp vụ gốc (hoàn thành phiếu khám, bán thuốc, hủy phiếu bán), tiến trình nền gửi có thử lại. Lỗi mạng không làm hỏng nghiệp vụ.
- Tác vụ nền: cập nhật chỉ mục khớp khi bệnh nhân thêm hoặc đổi số điện thoại; kéo danh sách liên kết mới và đẩy lịch sử.
- Màn Tạo hồ sơ bệnh nhân: nút "Lấy thông tin từ app" và hiển thị trạng thái yêu cầu; bản so sánh từng trường khi có khác biệt.
- Thu hồi liên kết: dừng đẩy sự kiện mới cho hồ sơ đó; dữ liệu phòng khám giữ nguyên.
- Ghi audit cho mọi yêu cầu lấy thông tin và thay đổi liên kết.

## 9. Màn hình app

1. Đăng nhập: số điện thoại, OTP.
2. Chọn hồ sơ: bản thân và người thân; thêm người thân.
3. Xác nhận hồ sơ gợi ý (thông tin che bớt, nút "Đây là tôi", "Người thân", "Không phải").
4. Hôm nay: các lần nhắc uống thuốc, đánh dấu đã uống, lịch tái khám sắp tới.
5. Toa thuốc: danh sách và chi tiết, QR mã đơn thuốc.
6. Lịch sử: dòng thời gian khám và mua thuốc, lọc theo hồ sơ và đơn vị.
7. Đơn vị: các phòng khám đã khám hay mua thuốc, ngày gần nhất, trạng thái chia sẻ.
8. Cài đặt: giờ nhắc theo buổi, hiện tên thuốc trên thông báo, quản lý đồng ý từng đơn vị, thu hồi, xóa tài khoản.

## 10. Bảo mật và quyền riêng tư

- OTP 6 số, hạn 5 phút, tối đa 5 lần thử, giới hạn số yêu cầu OTP mỗi số mỗi giờ và mỗi thiết bị.
- Mã hóa nội dung sự kiện khi lưu; mã hóa đường truyền; refresh token băm và thu hồi được.
- Nhật ký truy cập; bệnh nhân xem được ai (đơn vị nào) đã yêu cầu thông tin của mình.
- Chống dò: yêu cầu lấy thông tin luôn trả cùng một thông báo; giới hạn tần suất theo phòng khám.
- Xóa tài khoản: xóa hồ sơ, liên kết và sự kiện trên patient-api (không ảnh hưởng dữ liệu phòng khám đã có).
- Dữ liệu sức khỏe là dữ liệu cá nhân nhạy cảm (ví dụ Nghị định 13/2023/NĐ-CP): cần văn bản đồng ý rõ ràng và rà soát pháp lý trước khi mở cho người dùng thật. Đây là điểm để kiểm tra với tư vấn pháp lý, không phải kết luận pháp lý.

## 11. Rủi ro và cách giảm

| Rủi ro | Cách giảm |
|---|---|
| Nhiều người dùng chung một số điện thoại | Bước xác nhận một chạm, thông tin che bớt, mỗi hồ sơ xác nhận riêng |
| Số điện thoại đổi chủ | Hiển thị cần xác nhận; thu hồi dễ; giai đoạn sau thêm quy trình đổi số |
| Dò số điện thoại ở phòng khám | Yêu cầu qua đồng ý của bệnh nhân, cùng thông báo cho mọi trường hợp, giới hạn tần suất |
| Nhắc sai liều gây hại | Chỉ nhắc từ toa đã chốt có liều cấu trúc; nội dung nhắc lấy nguyên từ toa; không tự tính lại |
| Trùng hồ sơ giữa đơn vị | Mỗi liên kết riêng, bệnh nhân là người xác nhận gộp |
| Chi phí tin nhắn OTP | Chọn nhà cung cấp SMS/Zalo phù hợp, giới hạn tần suất, theo dõi chi phí |
| Lộ dữ liệu nhạy cảm trên màn hình khóa | Thông báo mặc định không hiện tên thuốc |

## 12. Các bước thực hiện

| Mốc | Nội dung | Kết quả kiểm tra |
|---|---|---|
| M0 | Dựng `apps/patient-api` trong monorepo Ecosystem: khung NestJS, database `patient` và vai trò riêng, migration, xác thực khóa dịch vụ qua `/entitlement` (có đệm), cờ gói `ALLOW_PATIENT_APP` | Chạy được cục bộ, kiểm tra khóa dịch vụ đúng/sai/bị thu hồi |
| M1 | patient-api: tài khoản, OTP, phiên, hồ sơ bệnh nhân | Đăng ký/đăng nhập OTP, giới hạn tần suất, thêm người thân |
| M2 | patient-api: chỉ mục khớp, liên kết, đồng ý; TH Clinic đẩy chỉ mục và nhận liên kết | Xác nhận một chạm hoạt động, thu hồi dừng đồng bộ |
| M3 | Sự kiện VISIT, PRESCRIPTION, PURCHASE qua outbox và đồng bộ bù | Lịch sử và toa hiện đúng trên app, idempotent, hủy phiếu bán phản ánh đúng |
| M4 | App bệnh nhân: đăng nhập, chọn hồ sơ, lịch sử, toa, QR | Dùng được trên máy thật |
| M5 | Nhắc uống thuốc cục bộ và nhắc tái khám; cài đặt giờ | Nhắc đúng giờ, đúng buổi, kết thúc đúng ngày |
| M6 | Luồng phòng khám lấy thông tin từ app (yêu cầu, đồng ý, so sánh trường) | Chống dò, hết hạn đúng, không ghi đè tự động |
| M7 | Rà soát bảo mật, pháp lý, thử với một phòng khám thật | Danh sách kiểm tra bảo mật đạt, văn bản đồng ý được duyệt |

## 13. Việc cần bạn quyết định trước khi làm M1 (M0 làm được ngay, không cần quyết gì)

1. **Nhà cung cấp OTP:** SMS thông thường hay Zalo; ngân sách chấp nhận được.
2. **Tên và nhận diện app** (tách với "TH Clinic" dành cho nhân viên hay cùng thương hiệu).
3. **Có đưa tiền thuốc vào lịch sử mua thuốc** của bệnh nhân hay không (đề xuất giai đoạn 1 chưa đưa).
4. **Văn bản đồng ý và chính sách quyền riêng tư:** ai soạn và duyệt, trước khi mở cho người dùng thật.
5. **Phòng khám thử nghiệm đầu tiên** và thời điểm mong muốn.
