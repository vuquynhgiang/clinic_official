---
title: 'Spike T6 - Ánh xạ tài khoản giữa EcosystemClinic và TH Clinic'
type: 'planning'
created: '2026-11-10'
status: 'đã chốt phương án B (2026-11-10), đã triển khai'
related: 'ecosystem-integration-giai-doan-1.md (story T6)'
---

# Spike T6: ánh xạ tài khoản / SSO

## 1. Hiện trạng (đã đọc code)

| | EcosystemClinic | TH Clinic |
|---|---|---|
| Tài khoản phòng khám | `tenant_users` (email + mật khẩu), vai trò `tenant_user_roles`, chi nhánh `tenant_user_branches`; chủ và nhân viên được mời qua link kích hoạt (`user_invitations`) | `DoctorAccount` (username + mật khẩu băm), chưa có vai trò; **không có giao diện tạo tài khoản**, tạo bằng `scripts/create-doctor.mjs` |
| Đăng nhập | `POST /clinic/auth/login` (email + mật khẩu) trả JWT audience `tenant`, ký bằng `JWT_SECRET_TENANT` (đối xứng, hết hạn 8 giờ). Tài khoản nền tảng riêng: `/admin/auth/*` có MFA, audience `platform`, khóa ký khác | Token ngẫu nhiên lưu băm trong `AuthSession`: access 15 phút, refresh 7 ngày, cookie web hoặc Bearer cho mobile |
| Quyền | Danh mục riêng (`visit.examine`, `stock.receive`, ...) | `ASSISTANT_PERMISSIONS`, báo cáo `report.*`/`dataset.*`; mọi tài khoản hiện ngang quyền |
| Mô hình tenant | Một DB chung, RLS theo tenant | Mỗi tenant một database riêng (Q2), chưa có `tenant_id` |

Ràng buộc đã chốt: Ecosystem không nằm trong repo TH Clinic (Q3); TH Clinic không được tạo đường vòng quanh `AuthSession` (story T6); khi không gọi được Ecosystem thì phòng khám **vẫn phải đăng nhập và khám bệnh được**.

## 2. Các phương án

### A. Giữ hai hệ thống tài khoản tách rời (không liên kết)
Chủ phòng khám tạo tài khoản TH Clinic bằng script như hiện nay. `tenant_users` bên Ecosystem chỉ dùng cho khu vực quản trị bên đó.
- **Được:** không phải làm gì, không phụ thuộc mạng, không đổi bảo mật.
- **Mất:** hai mật khẩu, nhân sự quản lý ở hai nơi; hạn ngạch `max_users` của gói **không có chỗ áp**; đổi nhân sự bên Ecosystem không phản ánh sang TH Clinic.

### B. Liên kết định danh + cấp tài khoản một chiều (đề xuất giai đoạn 1)
Thêm cột `externalSubject` (id `tenant_users`) vào `DoctorAccount`. Tài khoản **vẫn đăng nhập bằng mật khẩu của TH Clinic**. Ecosystem chỉ là nơi khai báo "ai thuộc phòng khám này", TH Clinic đọc danh sách đó (hoặc nhận đẩy) để tạo, khóa tài khoản và đếm hạn ngạch.
- **Được:** áp được `max_users` (chặn tạo tài khoản vượt hạn ngạch); nhân viên nghỉ việc thì khóa được từ Ecosystem; hoạt động được kể cả khi Ecosystem chết (đăng nhập hoàn toàn cục bộ); không đụng `AuthSession`.
- **Mất:** vẫn hai mật khẩu; cần một kênh đồng bộ danh sách nhân sự (kéo định kỳ hoặc khi mở màn quản lý) và cách xử lý lệch dữ liệu.
- **Công việc ước lượng:** 1 cột + migration, 1 API đọc nhân sự từ Ecosystem (khóa dịch vụ đã có), màn "Tài khoản" trong TH Clinic (tạo/khóa/đặt lại mật khẩu, thay script), áp `max_users`.

### C. Đăng nhập một lần (SSO) bằng token trao đổi
Người dùng đăng nhập ở Ecosystem (`/clinic/auth/login`), nhận JWT `tenant`; TH Clinic có route `/auth/sso`, xác minh JWT rồi **đổi lấy `AuthSession` cục bộ** như đăng nhập thường (đúng yêu cầu "không vòng quanh AuthSession"). Tài khoản được tạo khi đăng nhập lần đầu theo `externalSubject`.
- **Được:** một mật khẩu duy nhất; vai trò Ecosystem có thể ánh xạ sang quyền TH Clinic về sau; đóng hẳn lệch nhân sự.
- **Mất / rủi ro:**
  - JWT hiện ký đối xứng: TH Clinic phải giữ cùng khóa bí mật của Ecosystem. Muốn an toàn cần chuyển sang ký bất đối xứng (Ecosystem giữ khóa riêng, TH Clinic chỉ giữ khóa công khai), đây là thay đổi bên Ecosystem.
  - Phụ thuộc Ecosystem khi đăng nhập: bắt buộc giữ đường đăng nhập cục bộ làm dự phòng, nếu không Ecosystem chết là cả phòng khám không vào được.
  - Mobile (Bearer) cần luồng riêng; đăng xuất và thu hồi phiên phải đồng bộ hai bên (JWT 8 giờ không thu hồi được tức thì).
  - Phải có giao diện đăng nhập tenant ở Ecosystem (hiện có API, chưa rõ giao diện).
- **Công việc ước lượng:** lớn, kéo theo thay đổi ở cả hai repo; nên làm sau B.

### D. TH Clinic làm nguồn danh tính cho Ecosystem
Loại bỏ: đảo ngược ranh giới trách nhiệm đã chốt (Ecosystem là mặt phẳng điều khiển).

## 3. So sánh nhanh

| Tiêu chí | A | B | C |
|---|---|---|---|
| Một mật khẩu | không | không | **có** |
| Áp `max_users` | không | **có** | có |
| Khóa nhân viên từ Ecosystem | không | **có** | có |
| Chạy khi Ecosystem chết | **có** | **có** | chỉ nhờ đường dự phòng |
| Đổi bên Ecosystem | không | ít (kênh đọc nhân sự) | nhiều (khóa bất đối xứng, giao diện đăng nhập) |
| Rủi ro bảo mật mới | không | thấp | trung bình (chia sẻ khóa, thu hồi phiên) |
| Công sức | 0 | vừa | lớn |

## 4. Đề xuất

Làm **B ở giai đoạn 1**, thiết kế để **C là bước kế tiếp mà không phải làm lại**: cột `externalSubject` và mô hình "tài khoản cục bộ có liên kết" dùng được cho cả hai. Lý do: B đạt hai mục tiêu thực tế (kiểm soát hạn ngạch và vòng đời nhân sự) với rủi ro thấp nhất và giữ nguyên nguyên tắc "không khóa nhầm phòng khám".

## 5. Cần chủ dự án quyết định

1. Chọn A, B hay C cho giai đoạn 1 (đề xuất B).
2. Với B: nguồn danh sách nhân sự là **kéo** (TH Clinic hỏi Ecosystem khi mở màn Tài khoản) hay **đẩy** (Ecosystem gọi sang khi có thay đổi)? Đề xuất **kéo**, vì không cần mở cổng vào TH Clinic.
3. Ai được tạo/khóa tài khoản TH Clinic: chủ phòng khám trong màn Tài khoản, hay chỉ quản trị hệ thống bên Ecosystem?
4. Hạn ngạch `max_users` đếm cả tài khoản đã khóa hay chỉ tài khoản đang hoạt động? (đề xuất: chỉ đang hoạt động)
5. Vai trò: giữ "ngang quyền" như hiện nay hay bắt đầu mang vai trò từ Ecosystem sang? (đề xuất: giữ nguyên, để RBAC làm riêng)

## 6. Chưa xác minh

Chưa đọc `apps/web` của Ecosystem để biết đã có giao diện đăng nhập cho nhân viên phòng khám chưa; chưa chạy thử luồng `/clinic/auth/login`. Ước lượng công sức là phỏng đoán từ đọc code, chưa tách task.

## 7. Quyết định đã chốt (2026-11-10)

Chọn **B** theo đề xuất: nguồn nhân sự **kéo** khi mở màn Tài khoản; chủ phòng khám tạo/khóa tài khoản trong TH Clinic; `max_users` chỉ đếm tài khoản đang hoạt động; vai trò giữ ngang quyền (RBAC làm riêng).

Đã làm: cột `external_subject`, màn Nhân viên (`/settings/staff`, trước đây `/accounts`), API `/api/accounts`, áp hạn ngạch, khóa một chiều từ Ecosystem khi mở màn; bên Ecosystem thêm `GET /entitlement/staff` (xác thực bằng khóa dịch vụ, chỉ đọc, không trả bí mật). **Giới hạn đã biết:** việc khóa từ Ecosystem chỉ có hiệu lực khi có người mở màn Tài khoản, chưa kiểm tra lúc đăng nhập (làm vậy sẽ bắt buộc gọi Ecosystem mỗi lần đăng nhập). Muốn khóa tức thì cần bước C hoặc cơ chế đẩy.
