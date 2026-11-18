# App bệnh nhân: thiết kế giai đoạn 1 (chỉ xem và nhắc)

Trạng thái: **đang triển khai**: M0 (khung patient-api, khóa dịch vụ, cờ gói), M1 (tài khoản, OTP SMS, phiên, hồ sơ) và M2 (chỉ mục khớp, liên kết, đồng ý) M3 (đẩy lịch sử khám, toa, mua thuốc) và M4 (app Expo cho bệnh nhân, `apps/patient-app`) đã xong ở `apps/patient-api` trong monorepo Ecosystem; các mốc còn lại xem mục 12. Tài liệu này chốt phạm vi, kiến trúc, mô hình dữ liệu, API và các bước làm cho giai đoạn 1 của app dành cho bệnh nhân, để bệnh nhân quản lý toa thuốc của mình và người thân, biết mình đã khám hay mua thuốc ở những đơn vị nào.

## 1. Quyết định đã chốt

| # | Quyết định |
|---|---|
| 1 | Bệnh nhân đăng ký bằng **số điện thoại + OTP**. |
| 2 | App thuộc về bệnh nhân. Đơn vị nào trong hệ sinh thái (Ecosystem) có hồ sơ khớp số điện thoại thì hồ sơ đó hiện lên app, qua **bước xác nhận một chạm**. |
| 3 | Giai đoạn 1 chỉ **xem và nhắc**. Chưa có đặt thuốc, thanh toán, đặt lịch, tư vấn từ xa. |
| 4 | Dữ liệu trong app **thuộc về bệnh nhân**: họ xem, thu hồi quyền, xóa tài khoản. Phòng khám chỉ nhận phần bệnh nhân cho phép. |
| 5 | Chiều ngược lại: khi phòng khám nhập số điện thoại của người đã có app, hệ thống **gợi ý đồng bộ**, nhưng chỉ lấy thông tin **sau khi bệnh nhân đồng ý**. |
| 6 | OTP gửi bằng **SMS** (qua cổng `SmsSender` thay được nhà cung cấp; cục bộ in mã ra log). OTP chỉ dùng ở bước đăng ký/đăng nhập, phiên giữ 60 ngày để giảm chi phí tin nhắn. |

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

> **Cập nhật 18/11/2026: tính năng người thân đang TẮT.** Chưa có cách chắc chắn để người thân tự đồng ý chia sẻ hồ sơ của họ (mục 14), nên app ẩn nút "Người thân" khi xác nhận hồ sơ và nút "Thêm người thân" ở Quản lý hồ sơ (`apps/patient-app/lib/features.ts`, `RELATIVES_ENABLED = false`), và `patient-api` từ chối với mã `RELATIVES_DISABLED` (403) các lời gọi trả lời `DEPENDENT` và tạo hồ sơ người thân, trừ khi đặt `PATIENT_RELATIVES_ENABLED=true`. Chỉ còn "Đây là tôi" và "Không phải". Hồ sơ người thân đã tạo từ trước (nếu có) không bị xóa. Các bước 3 và 4 dưới đây về "Người thân" chỉ áp dụng khi bật lại.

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

### 4.2b Báo phiếu khám mới hoàn thành (18/11/2026, bản trong app)
- Khi phòng khám hoàn thành phiếu khám, TH Clinic đẩy ngay sự kiện VISIT lên `patient-api` (đồng bộ nền, không giãn cách). App tải lại tổng quan khi mở app và khi quay lại app; lúc app đang mở, **mỗi 30 giây** hỏi nhẹ phiếu khám mới nhất và chỉ tải lại đầy đủ khi nó đổi. Thấy lần khám chưa có trong mốc đã lưu trên máy thì: (1) thêm mục "Phiếu khám mới" lên chuông (có số trên chuông, bấm mở chi tiết phiếu khám, mở xem xong thì bỏ khỏi mục này), (2) hiện **một thông báo cục bộ** cho mỗi phiếu: "Phiếu khám mới" kèm "<phòng khám> đã hoàn thành phiếu khám PK… Mở để xem kết quả và toa thuốc." (không có chẩn đoán hay kết quả). Bấm thông báo mở chi tiết phiếu khám.
- Lần đầu sau khi đăng nhập hoặc cài app chỉ ghi mốc: các lần khám đã có sẵn không bị báo là mới. Mốc lưu trên máy theo từng hồ sơ (`thhealth.visits-seen.<profileId>`); mọi thay đổi mốc chạy qua một hàng đợi nên tải lại và thao tác "đã xem" chồng nhau không ghi đè lên nhau. Một phiếu chỉ được đánh dấu "đã báo" sau khi thông báo thật sự gửi được (chưa cấp quyền hay lỗi thì thử lại lần sau; tắt thông báo thì cố ý không báo). Thông báo kèm hồ sơ nên bấm vào tự chuyển đúng người trước khi mở phiếu.
- **Chưa phải push thật:** app đã đóng hẳn hoặc chạy nền lâu thì không được đánh thức; thông báo chỉ hiện khi app đang mở (hoặc ngay sau lần mở/đồng bộ kế tiếp). Push thật (Expo Push: bảng thiết bị và dịch vụ gửi ở `patient-api`, cần thiết bị thật và project EAS) để làm sau.
- Thử cả luồng ở máy dev: cần `patient-api` chạy và một dịch vụ trả lời `GET /entitlement` ở `ECOSYSTEM_URL` (Ecosystem API thật, hoặc một máy chủ giả lập dev trả `{ tenantId, status: "ACTIVE", flags: { ALLOW_PATIENT_APP: true }, ttlSeconds }` khi nhận đúng `x-service-key`). Không có dịch vụ này thì `patient-api` trả 503 cho mọi lời gọi của TH Clinic.

### 4.2c Banner chạy qua lại ở Home (18/11/2026)
Đầu Home (thay cho banner chào "Xin chào" gõ chữ trước đây) là băng banner ba mẫu (ảnh trong `apps/patient-app/assets/banners/`, cắt từ bản thiết kế): "Sức khỏe của bạn là ưu tiên hàng đầu" (bấm mở Hồ sơ sức khoẻ), "Đừng quên lịch uống thuốc hôm nay" (mở Toa thuốc), "Đã đến lúc kiểm tra sức khỏe" (mở Hồ sơ sức khoẻ lọc sẵn các lần khám có hẹn tái khám). Banner tràn hết bề ngang và lên sát mép trên màn hình (phần dưới thanh trạng thái được nối dài bằng màu của ảnh), chuông thông báo và biểu tượng ba sọc ngang mở menu (thay cho logo TH, ở mọi tab) nằm đè lên banner, bo hai góc dưới, ba gạch chỉ trang nằm đè lên đáy banner. Góc trái trên cùng, cùng dòng với chuông, có lời chào "Chào <họ tên tài khoản>!" (hồ sơ bản thân, kể cả khi đang xem hồ sơ người thân) hiện từng chữ, giữ khoảng 2,6 giây rồi tắt hết, trống một nhịp và hiện lại từ đầu, lặp mãi như lời chào gõ chữ cũ; chạy vòng tròn (cuối nối với đầu). Tự trượt mỗi 4,5 giây, chỉ khi tab Home đang hiện; vuốt tay thì tạm dừng trong lúc vuốt. Chữ nằm trong ảnh nên muốn đổi chữ phải thay ảnh; ảnh sáng màu, chưa có bản cho chế độ tối.

### 4.3 Nhắc uống thuốc
**Đã triển khai ở M5 (khác với dự kiến ở dưới):**
- Nhắc **riêng từng toa**, **mặc định bật và bắt đầu từ ngày kê toa** (từ 18/11/2026; công tắc và lựa chọn bắt đầu "Ngày kê toa"/"Hôm nay" ở khối Nhắc uống thuốc dưới danh sách thuốc của màn chi tiết toa). Bệnh nhân tắt từng toa thì giữ lựa chọn tắt; toa đã dừng dùng thì không nhắc. Vì mặc định bật nên app xin quyền thông báo ngay lần đầu vào app.
- Toa kê "N lần/ngày" (chưa chia buổi) vẫn sinh nhắc: gán buổi theo thông lệ (1 lần: sáng; 2: sáng, tối; 3: sáng, chiều, tối; 4: cả bốn buổi), liều lấy nguyên từ toa. Dòng thiếu liều, thiếu số ngày hoặc dùng khi cần thì không sinh nhắc.
- **Gộp theo buổi (18/11/2026, thay cho "nhắc riêng từng toa"):** mọi thuốc của mọi toa đang dùng cùng một buổi (cùng hồ sơ, cùng ngày) vào **một thông báo**, mỗi dòng ghi mã toa phía trước ("PK121126-003 · Allopurinol: 1 viên (trong bữa ăn)"). Hồ sơ khác nhau (bản thân và người thân) không gộp. Giờ nhắc là giờ buổi trong Cài đặt; **trước/sau ăn không còn dời giờ ±30 phút** (làm vậy mới gộp được thành một thông báo mỗi buổi). Trong mỗi buổi, thuốc xếp theo thời điểm uống: Lúc đói, Trước ăn, Trong bữa ăn, Sau ăn, Trước khi ngủ, Không dặn; mỗi toa một dòng gạch đầu dòng, thuốc cùng toa cách nhau dấu phẩy. Cùng định dạng này cho thông báo và thẻ trên Home. Nhắc tái khám: 08:00 ngày trước ngày hẹn, tắt/bật ở Cài đặt.
- Lịch nhắc được tính lại mỗi lần mở app, quay lại app và khi đổi cài đặt; thông báo đã lên lịch vẫn chạy khi mất mạng. iOS giữ tối đa 64 thông báo nên chỉ lên lịch 60 lần gần nhất (các lần xa hơn được bù khi mở app lại).
- Giờ nhắc theo giờ của máy; đăng xuất xóa toàn bộ thông báo đã lên lịch.
- **Trạng thái toa (18/11/2026):** Đang dùng (còn trong số ngày dùng), Đã dùng xong (hết số ngày), Dừng dùng (bệnh nhân bấm ở chi tiết toa, bấm Dùng lại để hoàn tác). Dừng dùng tắt luôn nhắc uống thuốc của toa; Dùng lại không tự bật nhắc lại. Trạng thái Dừng dùng chỉ lưu trên máy này, không đồng bộ lên phòng khám hay máy khác.
- **Đã uống và nhắc lại (18/11/2026):** thông báo uống thuốc có hai nút không mở app: "Đã uống" và "Nhắc lại sau N phút" (N chọn trong Hẹn giờ: 5, 10, 15, 30 phút hoặc 1 giờ, mặc định 10; nhãn nút đổi theo). "Đã uống" ghi nhận cả buổi và hủy lần nhắc lại đang chờ; "Nhắc lại" hẹn lại cùng nội dung và có thể bấm tiếp. Các lần nhắc lại đang chờ được giữ khi app tính lại lịch, chỉ bị xóa khi tắt Thông báo hoặc mất quyền thông báo. Chưa thử nút trên thông báo thật; nếu app đã bị tắt hẳn, iOS có thể chưa chạy mã app ngay khi bấm nên "Nhắc lại" bị trễ tới lần mở app kế tiếp (cần thử trên máy thật, ngoài Expo Go). **Bấm vào thân thông báo** (thay vì giữ/vuốt để hiện nút của hệ điều hành) mở tab Toa thuốc kèm hộp "Đã uống / Nhắc lại sau N phút / Để sau" ngay trong app, vì nhiều người không biết phải giữ hoặc vuốt xuống thông báo mới thấy nút.
- **Dữ liệu đã uống** lưu trên máy (`thhealth.doses-taken`, giữ 200 buổi gần nhất), khóa theo **hồ sơ, ngày và buổi** (`dose:<profileId>|<yyyy-MM-dd>|<slot>`), không theo toa, nên một lần tick áp dụng cho mọi toa cùng buổi. Không đồng bộ lên phòng khám hay máy khác. Cùng khóa này dùng cho thông báo, tick trên Home và lưới trong chi tiết toa.
- **Theo dõi trên app:** Home có stepper dọc "Uống thuốc hôm nay (x/y buổi)": nút tròn phía trước mỗi buổi để tick, đường nối chuyển màu khi hai buổi liền nhau đã uống, bấm thẻ mở tab Toa thuốc, mỗi thẻ hiện tối đa 2 dòng toa rồi "…"; bấm thẻ mở tab Toa thuốc đã lọc sẵn đúng các toa của buổi đó (chip "Uống thuốc buổi …" để bỏ lọc). Bấm vào thân thông báo trên điện thoại cũng mở tab Toa thuốc. Danh sách toa đang dùng có dòng "Hôm nay: x/y buổi". Chi tiết toa có thanh tab "Toa thuốc | Sáng | Trưa | Chiều | Tối": tab Toa thuốc là danh sách thuốc đầy đủ như trước, mỗi tab buổi chỉ liệt kê thuốc có lịch uống buổi đó, xếp theo trước/trong/sau ăn và ghi liều của buổi; mở toa từ danh sách đang lọc theo một buổi thì vào thẳng tab buổi đó. Thanh tiêu đề ghi mã phiếu khám; đầu toa (tên phòng khám, trạng thái, biểu tượng QR kèm mã đơn thuốc quốc gia) và thanh tab đứng yên khi cuộn; bấm biểu tượng QR mở trang riêng `prescription-qr` để nhà thuốc quét. Chưa có logo phòng khám trong dữ liệu đồng bộ nên đầu toa tạm hiện chữ viết tắt của tên phòng khám. Chi tiết toa cũng có lưới "Theo dõi uống thuốc" (ngày × buổi của cả đợt, bấm ô để tick hoặc bỏ tick tới hôm nay). Theo dõi không phụ thuộc công tắc nhắc, chỉ loại toa đã Dừng dùng.
- Chưa có: nhắc khi hết thuốc.

**Dự kiến ban đầu:**
- Sinh từ toa đã đồng bộ: mỗi buổi có liều trong lịch thì nhắc vào giờ buổi đó. Mặc định Sáng 07:00, Trưa 12:00, Chiều 17:00, Tối 20:00; bệnh nhân chỉnh giờ cho từng buổi. Quan hệ bữa ăn (trước/sau ăn) điều chỉnh giờ nhắc và hiện trong nội dung nhắc.
- Số ngày kết thúc theo `days` của dòng toa. Ngày bắt đầu mặc định là ngày kê toa, bệnh nhân đổi được ("Bắt đầu từ hôm nay").
- Nhắc tái khám lấy từ ngày hẹn của lần khám.
- Nội dung thông báo **luôn ghi tên thuốc và liều** ("Đến giờ uống thuốc buổi sáng của Bé An: Betaserc 24mg 1 viên"). Quyết định ngày 18/11/2026, thay cho dự kiến ban đầu là mặc định ẩn tên thuốc và cho bệnh nhân tự bật.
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

- **VISIT** (khi phiếu khám chuyển CONFIRMED): **mã phiếu khám ở phòng khám `visitId` (từ 18/11/2026; app ghép toa với lần khám theo `visitId`, thiếu thì theo mã phiếu khám kèm tên phòng khám, vì mã `PK<ddMMyy>-<NNN>` chỉ duy nhất trong từng phòng khám)**, ngày khám, tên phòng khám và chi nhánh, bác sĩ, chẩn đoán (văn bản và ICD-10), kết luận, dặn dò, ngày hẹn tái khám. **Từ 18/11/2026 gửi thêm** `paraclinical` (chỉ định cận lâm sàng chưa hủy: tên, giá, mô tả và kết luận của kết quả) và `bill` (phí khám, tiền cận lâm sàng, tiền toa theo quy trình cũ, tổng phải thu, cùng công thức `visitAmountDue`). Thuốc mua tại quầy dược vẫn tách riêng (PURCHASE), không nằm trong `bill`. Sự kiện gửi trước ngày này thiếu hai trường trên: app hiện "Chưa có thông tin chi phí" cho tới khi phiếu được gửi lại (đẩy bù hoặc hoàn thành lại).
- **PRESCRIPTION** (cùng lúc): các dòng toa: tên thuốc, hoạt chất, liều theo buổi, quan hệ bữa ăn, số ngày, số lượng, đơn vị, cách dùng, mã đơn thuốc quốc gia. **Từ 18/11/2026 mỗi dòng toa kèm `imageThumbs`**: các ảnh thuốc thu nhỏ (khoảng 100 x 100, vài KB, data URI JPEG; ảnh mặc định mà phòng khám khai báo đứng đầu, tối đa 4 ảnh mỗi thuốc; không có thì ảnh thu nhỏ cũ của thuốc) để bệnh nhân nhận ra thuốc bằng hình dạng và màu sắc. App hiện ảnh đầu làm biểu tượng đầu thẻ thuốc (chưa có ảnh thì hiện biểu tượng viên thuốc, thuốc nhiều ảnh có số ảnh ở góc); bấm vào ảnh mở cửa sổ xem lớn hơn, vuốt ngang xem từng ảnh, bấm ra ngoài hoặc nút đóng để tắt. Mỗi sự kiện tối đa 64 KB nên tổng ảnh của một toa có hạn mức khoảng 36 KB: thuốc nào cũng được ảnh đầu trước, ảnh phụ chỉ thêm khi còn chỗ; ảnh quá 8 KB bị bỏ qua. Ảnh thu nhỏ khi phóng to trong cửa sổ xem sẽ bị mờ/vỡ hạt; muốn nét hơn cần ảnh lớn hơn theo yêu cầu (danh mục ảnh ở `patient-api`). Toa đã đồng bộ trước ngày này chưa có ảnh cho tới khi phiếu được gửi lại (đẩy bù hoặc hoàn thành lại). **Quyết định 18/11/2026: ảnh trên toa là bản chụp tại lúc toa được gửi, KHÔNG tự cập nhật khi phòng khám thêm, đổi hay xóa ảnh trong danh mục thuốc**, để truy vết được toa đã qua đúng như bệnh nhân từng nhận. Ảnh chỉ làm mới khi chính phiếu khám đó được gửi lại vì lý do khác (mở lại rồi hoàn thành lại, đẩy bù khi bệnh nhân liên kết lại, hoặc xếp lại thủ công).
- **PURCHASE** (khi quầy dược bán thuốc): mã phiếu bán, ngày giờ, đơn vị bán, từng dòng thuốc, số lượng, đơn vị. **Tiền chưa đưa vào giai đoạn 1.**
- **PURCHASE_VOID** (khi hủy phiếu bán): đánh dấu phiếu mua đã hủy.
- Không gửi ghi chú nội bộ, giá vốn, ghi chú chỉ định của bác sĩ, hình ảnh cận lâm sàng, thông tin nhân viên ngoài tên bác sĩ.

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

### Đã triển khai ở M2 (khác với dự kiến ban đầu)
- **Chỉ mục khớp không dùng hàng đợi (outbox):** là trạng thái dựng lại được từ bảng bệnh nhân, nên TH Clinic đẩy theo con trỏ `(updated_at, id)` của hồ sơ; chạy lại bao nhiêu lần cũng được. Hàng đợi outbox chỉ cần ở M3 cho sự kiện khám/toa/bán thuốc.
- **patient-api tự băm số điện thoại và che tên:** TH Clinic gửi số đã chuẩn hóa qua HTTPS, patient-api băm HMAC rồi bỏ số thô; tên lưu dạng che ("N*** V*** A***"), kèm năm sinh.
- **Kích hoạt đồng bộ:** nút "Đồng bộ ngay" ở Cấu hình hệ thống, App bệnh nhân (chỉ chủ phòng khám bật/tắt); và tự đồng bộ nền (`after()` của Next.js, tối thiểu 30 giây một lần) sau khi thêm hoặc sửa hồ sơ bệnh nhân. Chưa có bộ lập lịch định kỳ: liên kết mới từ app chỉ về khi có một trong hai kích hoạt trên.
- **Một hồ sơ phòng khám có thể được nhiều tài khoản app liên kết** (cha mẹ và ông bà cùng quản lý một bé); mỗi tài khoản xác nhận riêng và thu hồi riêng.
- Kéo liên kết bằng con trỏ số nguyên (`GET /service/patient-links?cursor=`), thứ tự theo thay đổi.

### Đã triển khai ở M3 (khác với dự kiến ban đầu)
- **Hàng đợi chỉ lưu "đối tượng nào vừa đổi"** (`patient_app_outbox`, ghi cùng transaction với hoàn thành/mở lại/hủy phiếu khám, bán và hủy phiếu bán thuốc), không lưu nội dung. Nội dung dựng lúc gửi từ **trạng thái hiện tại**, nên nhiều thay đổi liên tiếp chỉ gửi một lần và luôn mới nhất. `version` = mã dòng lớn nhất của đối tượng, tăng dần, patient-api bỏ bản cũ đến muộn.
- **Trạng thái thay cho sự kiện riêng:** phiếu khám/toa có `CONFIRMED` hoặc `RETRACTED` (mở lại hay hủy phiếu thì app ẩn khỏi lịch sử); phiếu bán có `ACTIVE` hoặc `VOID` (không có sự kiện `PURCHASE_VOID` riêng). Patient-api chỉ giữ bản mới nhất của mỗi đối tượng (duy nhất theo tenant, loại, mã đối tượng).
- **Khóa theo hồ sơ phòng khám, không theo liên kết:** nhiều tài khoản cùng liên kết một hồ sơ thì chỉ lưu một bản; ai xem được do liên kết còn hiệu lực và đồng ý đúng phạm vi quyết định lúc đọc. Thu hồi liên kết cuối cùng thì **xóa dữ liệu đã nhận**; liên kết lại thì phòng khám đẩy bù.
- **Đẩy bù:** khi TH Clinic nhận một liên kết mới (hoặc liên kết lại), mọi phiếu khám đã chốt và mọi phiếu bán của hồ sơ đó được xếp vào hàng đợi.
- **Mã hóa:** nội dung sự kiện mã hóa AES-256-GCM khi lưu, gắn (tenant, loại, mã đối tượng) làm dữ liệu xác thực; khóa ở biến `EVENT_ENCRYPTION_KEY`.
- **Không gửi:** lý do khám, triệu chứng, khám thực thể, ghi chú nội bộ, hình thức thanh toán, thông tin nhân viên ngoài tên bác sĩ. (Giá và tiền phiếu khám được gửi từ 18/11/2026, xem mục 6; trước đó là không gửi.)
- **Lỗi:** mất mạng hoặc gói tắt thì giữ nguyên hàng đợi và thử lại lượt sau; dữ liệu bị từ chối quá 5 lần thì bỏ để không chặn hàng đợi.
- **API app:** `GET /patient/timeline?profileId=&limit=&before=`, `GET /patient/prescriptions/:id`, `GET /patient/clinics`.

### Đã triển khai ở M4
- App **TH Health** (tên tạm, chưa chốt thương hiệu) ở `apps/patient-app`: gói Expo riêng cùng phiên bản với `apps/mobile`, gọi patient-api. Màn hình: đăng nhập OTP, tab Lịch sử, Toa thuốc, Đơn vị, Cài đặt; chi tiết toa kèm mã QR đơn thuốc quốc gia; xác nhận hồ sơ gợi ý (Đây là tôi, Người thân, Không phải); chọn, thêm, sửa hồ sơ; ngừng chia sẻ với từng đơn vị.
- Client tự làm mới phiên (refresh token xoay vòng, một lần làm mới dùng chung); phiên lưu ở Keychain/Keystore; mất mạng khi mở app thì vẫn vào được.
- Chưa có: xóa tài khoản, thông báo đẩy, màn hình tái khám riêng. Bản chạy trên điện thoại thật chưa thử (chỉ thử bằng bản web).

## 9. Màn hình app

**Điều hướng đã làm (thay cho danh sách bên dưới):** thanh tab nổi chỉ có icon theo kiểu app TH Clinic (`apps/mobile/components/shared/custom-tab-bar.tsx`): bong bóng tab đang chọn trượt theo tab, bấm bong bóng thì thanh thu thành bong bóng kéo thả được. Ba mục theo thứ tự: Hồ sơ bệnh (dựng giống phần Hồ sơ bệnh trong màn Hồ sơ bệnh nhân của app TH Clinic: đầu trang là hồ sơ đang xem, bấm để đổi; dưới là dải thẻ chỉ số bấm được (Lần khám, Tháng này, Có tái khám, Đơn vị), ô tìm kiếm kèm nút Bộ lọc (bảng trượt từ dưới lên: Đơn vị và Bác sĩ chọn nhiều, Thời gian chọn nhanh hoặc chọn khoảng ngày trên lịch, chỉ lần khám có hẹn tái khám), các bộ lọc đang bật hiện thành chip bấm để bỏ, và danh sách các lần khám bấm để mở rộng), Home (dựng giống Home của app TH Clinic: banner chào gõ chữ, dải thẻ chỉ số, bốn lối tắt, lời mời xác nhận hồ sơ, rồi các nhóm uống thuốc hôm nay, tái khám sắp tới, toa gần nhất và biểu đồ lần khám 6 tháng), Toa thuốc (cùng bố cục với Hồ sơ bệnh: thẻ chỉ số Toa thuốc, Tháng này, Đang dùng, Đơn vị; tìm kiếm; bộ lọc đơn vị, thời gian, có mã đơn thuốc quốc gia). Đầu mỗi tab có chuông thông báo (hồ sơ chờ xác nhận, số buổi uống thuốc hôm nay chưa uống, tái khám trong 3 ngày) và logo mở menu trượt từ bên phải: nhóm Tài khoản (Quản lý hồ sơ gồm thông tin tài khoản, Quản lý đơn vị là các phòng khám đã liên kết), nhóm Cài đặt (Hẹn giờ gồm hai nhóm: Nhắc uống thuốc (bật thì chọn giờ sáng, trưa, chiều, tối) và Nhắc tái khám (bật thì chọn trong danh sách thả xuống: cùng ngày hẹn, trước 1, 2, 3 ngày, 1 tuần hoặc Tùy chỉnh nhập số ngày từ 0 đến 90, và giờ nhắc; đã quá giờ nhắc thì không nhắc nữa); công tắc Thông báo trong menu bật/tắt mọi thông báo ngoài màn hình; Chế độ tối), và Đăng xuất. Các màn con (Hẹn giờ, Quản lý đơn vị, Quản lý hồ sơ, Sửa hồ sơ, Xác nhận hồ sơ, Chi tiết toa) có thanh trên cùng kiểu TH Clinic: mũi tên quay lại không kèm chữ và tiêu đề; vuốt từ mép trái (iOS) quay về màn trước. **Lịch sử mua thuốc (PURCHASE) hiện chưa có chỗ hiển thị nào** vì dòng thời gian gộp cũ đã bỏ; dữ liệu vẫn được đồng bộ về `patient-api`. Cần quyết định đặt ở đâu (mục riêng trong Toa thuốc hoặc trong Hồ sơ bệnh).

1. Đăng nhập: số điện thoại, OTP.
2. Chọn hồ sơ: bản thân và người thân; thêm người thân.
3. Xác nhận hồ sơ gợi ý (thông tin che bớt, nút "Đây là tôi", "Người thân", "Không phải").
4. Hôm nay (đã làm trong Home): stepper các buổi uống thuốc có tick đã uống, lịch tái khám sắp tới.
5. Toa thuốc: danh sách và chi tiết, QR mã đơn thuốc.
6. Lịch sử: dòng thời gian khám và mua thuốc, lọc theo hồ sơ và đơn vị.
7. Đơn vị: các phòng khám đã khám hay mua thuốc, ngày gần nhất, trạng thái chia sẻ.
8. Cài đặt: giờ nhắc theo buổi, quản lý đồng ý từng đơn vị, thu hồi, xóa tài khoản.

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
| Lộ dữ liệu nhạy cảm trên màn hình khóa | Chấp nhận rủi ro: thông báo luôn ghi tên thuốc; người dùng có thể tắt thông báo ngoài màn hình trong menu. Có thể cân nhắc lại bằng cài đặt ẩn nội dung của hệ điều hành |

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

## 14. Việc cần xem lại: xác minh người nhận hồ sơ và người thân (chưa quyết, chưa làm)

**Quyết định 18/11/2026: tạm tắt hẳn tính năng người thân** (ở cả app và `patient-api`) cho tới khi có giải pháp triệt để để người thân tự đồng ý; xem khung trích dẫn ở mục 4.1.

Ghi lại từ thảo luận ngày 17/11/2026 để xem sau.

**Hiện tại:**
- Hồ sơ phòng khám chỉ được gợi ý cho tài khoản có số điện thoại đã xác thực OTP trùng `phoneNormalized` của hồ sơ. Đây là bằng chứng duy nhất; không có bước đối chiếu thêm hay duyệt từ phòng khám.
- Chọn "Người thân" không xác minh quan hệ: nó chỉ tạo hồ sơ phụ trong tài khoản cho bản ghi đã trùng số. Bệnh nhân thấy tên che bớt và năm sinh, phải bấm xác nhận, mỗi quyền (khám, toa, mua thuốc) thu hồi được, mọi thao tác có audit.
- Chỉ `phoneNormalized` của bệnh nhân được đồng bộ sang `patient-api`. Trường SĐT người giám hộ (`guardian_phone`) **chưa** được đồng bộ.

**Rủi ro:**
- Ai kiểm soát được số điện thoại ghi trên hồ sơ thì xem được hồ sơ đó. Rủi ro lớn nhất là số SIM bị cấp lại cho người khác: người mới nhận được lịch sử của chủ cũ.
- Số dùng chung trong gia đình thì thành viên xem được hồ sơ của nhau.
- Con nhỏ: chạy được nếu phòng khám ghi số bố/mẹ vào hồ sơ bé; hồ sơ bé chỉ có số ở trường người giám hộ thì bố/mẹ không thấy gì. Cha mẹ già không có số: chỉ chạy nếu hồ sơ ghi số của con; nếu không thì không tìm thấy.

**Phương án (chưa chọn):**
1. Đồng bộ thêm SĐT người giám hộ (việc nhỏ, giải quyết trường hợp trẻ em).
2. Khi xác nhận hồ sơ, yêu cầu đối chiếu thêm một thông tin mà người nhặt được SIM cũ không biết (ngày sinh đầy đủ hoặc mã bệnh nhân in trên toa/giấy hẹn).
3. Phòng khám duyệt từng hồ sơ người thân trong TH Clinic (lễ tân đối chiếu giấy tờ).
4. Giới hạn số hồ sơ người thân mỗi tài khoản và cho phòng khám thu hồi liên kết từ phía TH Clinic.

Đề xuất của tôi: làm (1) và (2) trước; (3) cần bàn với chủ phòng khám.
