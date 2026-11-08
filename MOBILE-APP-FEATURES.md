# Home Care Mobile — Tính năng & Yêu cầu

Tài liệu mô tả toàn bộ tính năng và yêu cầu của app mobile **homecare_mobile** (React Native / Expo 54), cập nhật theo nhánh `feature/nurse-assessment-workspace`.

> Ký hiệu trạng thái: ✅ đã làm và đã kiểm tra · 🟡 đã làm nhưng chưa kiểm chứng đầy đủ (backend thật, thiết bị thật) · ⏳ chưa làm / chờ backend.

---

## 1. Tổng quan

| Mục | Nội dung |
|---|---|
| Đối tượng | Nhân viên chăm sóc tại nhà: **Nurse**, **Health Coach**, **Staff** |
| Nền tảng | iOS & Android |
| Công nghệ | React Native 0.81.5, Expo ~54, TypeScript, Uniwind/Tailwind, Zustand, TanStack Query, react-hook-form + zod |
| Ngôn ngữ giao diện | Tiếng Việt (mặc định) và tiếng Anh |
| Bản build | `development` / `staging` / `production` (xem README.md và OTA_GUIDE.md) |

Tài liệu nghiệp vụ chi tiết nằm ở thư mục `requirement/` và các file mô tả RA, SV ở thư mục gốc.

---

## 2. Vai trò và điều hướng

Vai trò (`roleGroup`) lấy từ `profile.type`: `NURSE`, `HEALTH_COACH`, `STAFF`. Không xác định được vai trò thì bị từ chối truy cập (đăng xuất ngay lúc đăng nhập). Giao diện rẽ nhánh theo các selector `useIsNurse`, `useIsHealthCoach`, `useIsStaff`, không dựa trực tiếp vào `profile.type`.

| Vai trò | Thanh tab dưới cùng |
|---|---|
| Nurse | **Member · Home · Assessment** |
| Health Coach | Home · Assessments · Actions · Profile |
| Staff | Actions · Profile |

Thanh tab của Nurse là thanh nổi chỉ có icon: tab đang chọn là một "bong bóng" nằm trong thanh; bấm lại tab đang chọn thì thanh thu thành một bong bóng duy nhất, kéo thả được tới vị trí khác (vị trí được lưu).

Menu bên phải (drawer) mở bằng icon 3 sọc ngang ở tab Home; chuông thông báo nằm ở các tab Home, Member, Assessment.

---

## 3. Xác thực và bảo mật

- Đăng nhập email/mật khẩu; tuỳ chọn Remember me (lưu email); Forgot Password (gửi mã, xác minh, đặt lại).
- Face ID / sinh trắc học: refresh token lưu trong Keychain, đăng nhập bằng Face ID sẽ xoay token qua `/auth/refresh-token`.
- Phiên (`authStore`): `loading | authenticated | locked | unauthenticated`.
- Khóa nền: sau **3 phút** ở nền, app khóa (nếu bật sinh trắc) hoặc đăng xuất.
- Lỗi HTTP 401: connector tự làm mới token; làm mới thất bại thì hiện cảnh báo hết phiên một lần rồi đăng xuất.
- Đăng xuất: thu hồi token, gỡ đăng ký thiết bị nhận thông báo, xoá phiên và hồ sơ người dùng.

Màn đăng nhập (✅): nền kem với hình minh hoạ y tá và bà cụ, logo 1st Senior Cares ở góc trái trên, thẻ trắng chứa ô email/mật khẩu, nút Login xanh có mũi tên, nút Face ID khi được bật. Dark mode dùng nền tối, không dùng hình minh hoạ.

---

## 4. Tab Home (Nurse)

✅ Gồm các khối theo thứ tự:

1. **Banner chào**: hiệu ứng gõ chữ, hình nữ/nam theo giới tính, bản nền tối riêng; hiện trạng thái offline.
2. **4 thẻ KPI**: Visits (hôm nay), Overdue, Pending, Members. Bấm thẻ sẽ chuyển đến đúng tab/bộ lọc (Assessment ở chế độ lịch hoặc danh sách; Member).
3. **Today's Schedule**: dạng stepper dọc, hiện các phiếu đến hạn hôm nay cộng các phiếu nằm trong kế hoạch tuyến hôm nay. Phiếu đã hoàn thành lên đầu (theo giờ hoàn thành), sau đó là các phiếu theo thứ tự tuyến. Có nút **Optimize route**.
4. **Overdue Assessment** và **Pending Assessment**: tối đa vài dòng xem trước, có "View all"; nút **+ Today** thêm phiếu vào lịch hôm nay.

**Từ vựng trạng thái phiếu** (dùng thống nhất ở Home, Member, Assessment): Scheduled, Draft (đã nhập nhưng chưa check-in), In progress, To submit, In review, Submitted, Overdue. Hiển thị bằng chữ màu (không tag nền).

KPI ở Home và Assessment dùng cùng một cách tính (`visit-buckets.ts`) để hai nơi luôn khớp số.

---

## 5. Tab Member (Nurse)

✅
- Header "Member" với 3 thẻ KPI: Active, PSS, SFC (bấm để lọc). Chuông thông báo ở góc phải.
- **Ô tìm kiếm** dưới KPI: tên, Medicaid ID, Homecare ID.
- **Bộ lọc** (icon trên header): dropdown chọn nhiều **Program** (PSS, SFC) và **Status** (Active, Inactive), có đếm số bộ lọc đang bật và nút "Show N results".
- Mỗi dòng: avatar, tên và tuổi, trạng thái, Program · Homecare ID, ngày visit kế tiếp. Bấm vào mở **Member Profile**.

---

## 6. Tab Assessment (Nurse / Health Coach)

✅
- Header "Assessments" (hiệu ứng ánh sáng chạy qua chữ), ngày hôm nay, icon lịch và icon bộ lọc, 3 thẻ KPI: Overdue, Today, Pending.
- Hai chế độ: **Lịch** (chấm màu theo trạng thái từng ngày, danh sách phiếu của ngày chọn) và **Danh sách** (nhóm Overdue / Today / Upcoming / Completed).
- **Bộ lọc** dạng bottom sheet: ô tìm kiếm, **Status** và **Assessment type** (dropdown chọn nhiều), **Due date** (lịch chọn khoảng ngày từ–đến, kèm nút Today / Next 7 days / This month). Khoảng ngày chỉ áp dụng khi đã chọn đủ hai đầu.
- Thẻ phiếu: member, loại phiếu, dịch vụ, ngày đến hạn, nhãn Overdue/Today, trạng thái, nút gọi (hộp thoại gọi điện).
- Health Coach: nhận/trả phiếu (claim/return).

---

## 7. Luồng thực hiện một phiếu

`Visit detail` → `Forms list` → `Form fill (workspace)`

- **Visit detail**: thông tin member, check-in/check-out với kiểm tra hàng rào địa lý (VALID / WARNING / OUTSIDE_FENCE / FAR_OUTSIDE), ảnh visit tải lên qua hàng đợi offline.
- **Workspace** (✅): header gọn (avatar, tên, tag loại phiếu, trạng thái), stepper các bước (ẩn khi cuộn xuống, hiện khi cuộn lên), footer Back/Next.
- Có thể điền trước khi check-in (trạng thái Draft); nộp phiếu cần đã check-out.

### 7.1 Các loại phiếu

| Phiếu | Cấu trúc |
|---|---|
| **Initial Assessment (IA)** | 6 bước (Part 1…6) gồm Demographics, Home safety, Clinical/Medical, ADL, Care plan, Medication, Summary |
| **Re-Assessment (RA)** | 7 bước = bước của IA + **Extended** (đánh giá lại, dịch vụ, người chăm sóc). Kế thừa dữ liệu từ lần đánh giá trước, hiện lịch sử |
| **Supervisory Visit (SV)** | 5 tab, có tab Medication riêng với danh sách thuốc và thêm thuốc mới |

### 7.2 Quy ước form phẳng (kiểu IA)

- Mỗi nhóm có tiêu đề cỡ 17px đậm và thanh nhấn xanh; có thể thu gọn.
- Các ô dùng chung: `IaRow`, `IaInput`, `IaStatus`, `IaYesNo`, `IaMultiSelect`, `IaCheckRow`. Màu nhấn `#159B72`.
- **Lịch sử theo trường**: biểu tượng lịch sử mở hộp thoại chính giữa, hiện giá trị các lần trước của trường đó.
- Chữ trong dark mode dùng xám xanh dịu (`#D9E0E8`) để đỡ chói.

### 7.3 Medication

- Chọn **nhiều thuốc cùng lúc** từ danh mục (popup trượt từ dưới lên); **Dose** lấy từ hàm lượng, **Route** lấy từ dạng bào chế trong danh mục.
- Trạng thái mỗi thuốc chỉ có hai giá trị: **New** hoặc **Change**.
- Có danh sách thay đổi thuốc và lịch sử thuốc.

### 7.4 Summary và chữ ký

- Summary gom nhóm Attached (đặt trên khối Signatures).
- Chữ ký: **bắt buộc đủ**; sửa dữ liệu sau khi ký chỉ **cảnh báo**, không chặn. Ngày ký tự điền. Chữ ký đánh giá thuốc dùng chung. Tệp đính kèm tuỳ chọn, tối đa 10 MB.
- Checklist các mục còn thiếu theo từng bước.

### 7.5 Lưu nháp và đồng bộ

- ✅ Tự lưu bản nháp: ghi vào bộ nhớ cục bộ ngay khi nhập; đẩy lên server khi mở form, khi có mạng lại, khi app xuống nền và khi rời form.
- ✅ Dữ liệu không mất khi rời form hoặc thoát app.

---

## 8. Member Profile

✅ Hồ sơ member **tổng hợp từ các phiếu đã được duyệt**:
- Header: avatar, tên, tag, nút gọi và nút chỉ đường.
- Các tab hồ sơ, ảnh chụp (snapshot) thông tin mới nhất, lịch sử chỉ số sinh hiệu.
- Sau mỗi phiếu được duyệt, hồ sơ ghi nhận thêm; IA/RA/SV đều đọc lại hồ sơ này để kế thừa dữ liệu.
- ⏳ Mục Care plan tasks trong tab Care chưa làm.

---

## 9. Optimize Route

Mục tiêu: nurse chọn các phiếu cần đi hôm nay, app tính thứ tự di chuyển tối ưu rồi xác nhận kế hoạch.

- 🟡 Cửa sổ chọn: nhóm Today, Overdue, Upcoming (trong 7 ngày); tối đa **12** điểm dừng; phiếu không có toạ độ bị khoá. Chọn điểm xuất phát (nhà nurse, văn phòng công ty, vị trí hiện tại), tuỳ chọn quay về điểm xuất phát.
- Xem trước tuyến, đổi thứ tự điểm dừng, mở bản đồ ngoài để chỉ đường; xác nhận kế hoạch.
- Kế hoạch lưu trên máy theo **ngày** và theo **nurse** (đổi người dùng thì kế hoạch bị bỏ qua); phiếu trong kế hoạch xuất hiện ở Today's Schedule ngay lập tức.
- ⏳ Chưa nối: đọc lại tuyến từ backend (`routeSequenceIndex`), hàng đợi offline cho thao tác xác nhận, xác nhận backend chấp nhận phiếu khác ngày.

---

## 10. Thông báo

- Danh sách thông báo (✅): header có 3 thẻ Unread / Today / All, nhóm Today và Earlier, dòng phẳng có icon theo loại, giờ tương đối, chấm xanh chưa đọc, nút đánh dấu tất cả đã đọc.
- Đẩy thông báo FCM (`use-push-notifications`) và thông báo thời gian thực qua socket (`use-notification-socket`); badge chưa đọc cập nhật định kỳ.
- 🟡 **Banner ngoài điện thoại**: công tắc Notifications trong drawer (mục System) xin quyền và quyết định có hiện banner hay không. Dùng `expo-notifications`; cần kiểm tra thêm trên Android thật (cùng tồn tại với Firebase Messaging).
- Chế độ demo có bộ phát thông báo giả (✅, chỉ dùng để trình diễn).

---

## 11. Drawer (menu bên phải)

✅
- Đầu menu: avatar và tên; bấm vào để mở/thu thông tin (Role, Email, Phone, License number, Agency).
- **System**: công tắc Location, Notifications, Camera. Lần đầu sẽ xin quyền; đã quyết định rồi thì dẫn sang Settings của hệ điều hành.
- **Preferences**: Dark mode, ngôn ngữ (VI/EN), Face ID Unlock.
- My Tasks, phiên bản app, nút **Logout** (viên thuốc đỏ nhạt).

---

## 12. Tasks (Health Coach / Staff)

- `TaskListView`, `CreateTaskView` (tìm địa điểm bằng Geoapify), `TaskDetailView`.

## 13. Incident Report

- Màn báo cáo sự cố, riêng Nurse có các trường EDWP (`nurse-edwp-fields.tsx`).
- ⏳ Module Incidents đầy đủ chưa hoàn thành.

---

## 14. Offline

- Hàng đợi offline (`offlineQueueStore`) lưu bền và phát lại khi có mạng; payload tối đa 512 KB.
- Đã có: tải ảnh visit (`NURSE_ASSESSMENT_PHOTO_UPLOAD`); thử lại tối đa 5 lần (3 lần với ảnh, báo toast khi hết lượt).
- Bản nháp form lưu cục bộ và đồng bộ lại khi có mạng (mục 7.5).
- ⏳ Check-in/check-out offline chưa có.

---

## 15. Yêu cầu giao diện và hệ thống

- **Nền**: tab, form và các màn dùng nền kem `#FDFAF5`; dark mode `#0B0F19`. Thanh nhấn và nút chính xanh `#159B72`.
- **Token màu** tại `src/theme/colors.ts`: `primary`, `accent`, `danger`, `dangerStrong`, `dangerSoft`, `canvas`, `overlay`… Không dùng mã màu trực tiếp cho màu của design system.
- **Layout**: mọi màn bọc `MainLayout` rồi `BasicLayout`; dùng các component `~/components/ui` (Button, Card, Input, Typography, BackButton…), không dùng `Text`/`TextInput` trần trong UI.
- **Chữ**: mọi chuỗi hiển thị đi qua `t("key", { defaultValue })`.
- **Dữ liệu**: TanStack Query cho dữ liệu server; Zustand cho trạng thái dùng chung; form dùng react-hook-form + zod.
- **Điều hướng**: khai báo ở `root-navigation.tsx`, tham số route có kiểu, không dùng `any`; truyền ID rồi truy vấn lại, không truyền cả đối tượng.

---

## 16. Chế độ demo

Chạy được khi không có backend: dữ liệu member/phiếu mẫu, phiếu đã duyệt để kế thừa, xem trước và xác nhận tuyến, thông báo giả. Hiện **không còn nút** vào chế độ này trên màn đăng nhập (mã vẫn còn trong `src/demo/`). Đăng xuất sẽ tắt chế độ demo.

---

## 17. Kiểm thử và build

```bash
yarn type-check     # TypeScript
yarn test:unit      # node:test, ~286 test
yarn test:component # jest component test
yarn start          # Expo dev server
```

Chạy `yarn pre-ota` (= `yarn type-check`) trước khi đẩy OTA.

---

## 18. Việc còn tồn đọng

| Việc | Ghi chú |
|---|---|
| Xác nhận tên trường backend của IA/RA/SV, `gender` trong `/auth/userinfo` | Cần người phụ trách backend |
| Tuyến tối ưu: đọc lại từ backend, offline, phiếu khác ngày | Phase 2 |
| Thông báo ngoài điện thoại trên Android | Cần test máy thật |
| Check-in/out offline | Chưa làm |
| Care plan tasks trong Member Profile | Chưa làm |
| Checklist tư vấn 10 mục của IA | Chưa làm |
| Module Incidents, gửi PDF case manager | Chưa làm |
| Nhãn trạng thái và màu ở `visit-phase.ts` chưa qua i18n/theme | Dọn sau |
| Hiệu năng gõ khi danh sách phiếu dài (đọc bản nháp theo từng dòng) | Theo dõi |
| Ảnh minh hoạ login và logo | Cần file gốc nét và xác nhận quyền sử dụng |
