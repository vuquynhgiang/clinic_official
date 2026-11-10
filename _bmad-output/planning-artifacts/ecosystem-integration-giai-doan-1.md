---
title: 'Tích hợp EcosystemClinic (Super Admin) với TH Clinic - Giai đoạn 1'
type: 'planning'
created: '2026-11-08'
status: 'draft'
source: '/Users/giangvu/Documents/My job/EcosystemClinic (docs/BMAD_MedPharma_SaaS_Kit_v3, packages/shared)'
---

# Tích hợp EcosystemClinic - Giai đoạn 1

## 1. Mục tiêu

TH Clinic trở thành một tenant (loại `CLINIC`) của hệ sinh thái EcosystemClinic. Ecosystem là **mặt phẳng điều khiển** (tenant, gói cước, thuê bao); TH Clinic là **mặt phẳng dữ liệu** (lâm sàng, kho, Trợ lý AI), giữ nguyên nghiệp vụ hiện có.

Ngoài phạm vi giai đoạn 1: thêm `tenant_id`/RLS vào TH Clinic, dựng thêm chặng quy trình mới (tiếp đón, thu ngân, cận lâm sàng), nghiệp vụ nhà thuốc (POS), affiliate, cổng thanh toán tự động, email tự động khi đổi trạng thái.

## 2. Quyết định đã chốt

| # | Quyết định |
|---|---|
| Q1 | Superadmin là khu vực riêng, **không có Trợ lý AI**. Trợ lý AI chỉ dành cho tenant. |
| Q2 | Mỗi tenant một database/instance riêng. TH Clinic **chưa** thêm `tenant_id`/RLS. |
| Q3 | Ecosystem là service riêng, không nhập vào repo TH Clinic. TH Clinic đọc **entitlement** (trạng thái, cờ tính năng, hạn ngạch, loại hình) qua API hoặc token ngắn hạn. |
| Q4 | Số lượng tồn kho là số nguyên theo đơn vị cơ sở (D32 của Ecosystem), khớp TH Clinic (Cái). Bỏ `NUMERIC(12,3)` trong `project-context.md` của Ecosystem. |
| Q5 | **Không chạy cron.** Admin tự đổi trạng thái thuê bao, theo bảng chuyển hợp lệ, bắt buộc ghi lý do, ghi `subscription_events` + `audit_logs`. `valid_until` chỉ để tham khảo. Không có email nhắc 7/3 ngày; cột `reminder_*_sent_at` chưa dùng. |
| Q6 | Danh sách tenant có nhãn **"Quá hạn N ngày"** tính lúc xem + bộ lọc "Quá hạn chưa xử lý". Chỉ hiển thị, không tự đổi trạng thái. |
| Q7 | Báo cho phòng khám bằng **banner trong app**. Email outbox chỉ còn gửi thư mời owner. |
| Q8 | Super admin chọn `business_type` (`CLINIC` / `PHARMACY`) khi tạo tenant, **không đổi sau đó** (D20). |
| Q9 | Chỉ tenant `CLINIC` có mục "Cấu hình quy trình". `PHARMACY` giai đoạn 1 có một quy trình cố định "Bán hàng, có thu tiền", không có mục cấu hình. Tùy chọn bật/tắt Thu ngân của nhà thuốc để dành sau. |
| Q10 | Cấu hình quy trình **theo tenant**, không theo chi nhánh (TH Clinic chưa có thực thể chi nhánh). Giai đoạn 1 chỉ **lưu và hiển thị** cấu hình; chưa dựng chặng mới. |
| Q11 | UI theo style TH Clinic (teal, compact, `ModalTitle`, token trong `globals.css`, bảng kéo thả cột). Không dùng bảng màu `#0284C7` hay kiểu Odoo của Ecosystem; chỉ lấy ý tưởng tương tác. |

## 3. Ranh giới trách nhiệm

| Bên | Sở hữu | Không làm |
|---|---|---|
| Ecosystem (service riêng) | Tenant, gói cước (có phiên bản), thuê bao + state machine, đối soát thanh toán, tài khoản nền tảng + MFA, nhật ký nền tảng, API entitlement | Dữ liệu lâm sàng/kho của tenant |
| TH Clinic | Bệnh nhân, lượt khám, toa, kho/ledger, Trợ lý AI, cấu hình quy trình của chính nó | Tự tính trạng thái thuê bao từ `valid_until`; ghi vào dữ liệu nền tảng |

Nguyên tắc: TH Clinic chỉ tin trường `status` do Ecosystem trả về. Nếu không gọi được Ecosystem thì dùng bản entitlement cache gần nhất còn hạn; hết hạn cache và không gọi được thì **giữ chế độ hiện tại, không tự khóa** (tránh khóa nhầm phòng khám đang khám bệnh), có cảnh báo cho vận hành.

## 4. State machine thuê bao (admin thao tác thủ công)

```
TRIAL --(thanh toán)--> ACTIVE
TRIAL --(admin)--> GRACE_PERIOD
ACTIVE --(admin)--> GRACE_PERIOD
GRACE_PERIOD --(thanh toán)--> ACTIVE
GRACE_PERIOD --(admin)--> SUSPENDED   (chỉ đọc)
SUSPENDED --(thanh toán)--> ACTIVE
SUSPENDED --(admin, lý do)--> ARCHIVED
ARCHIVED --(thanh toán + admin)--> ACTIVE
```

Chuyển ngoài bảng bị từ chối. Công thức gia hạn giữ nguyên: `new_valid_until = max(now, valid_until) + chu kỳ đã thanh toán`.

## 5. Hợp đồng entitlement (đề xuất)

`GET /entitlement` (Ecosystem), xác thực bằng khóa dịch vụ giữa hai bên, trả:

```json
{
  "tenantId": "uuid",
  "businessType": "CLINIC",
  "status": "ACTIVE",
  "validUntil": "2026-12-31",
  "flags": { "ALLOW_SUBCLINICAL": false, "ALLOW_ASSISTANT": true },
  "quotas": { "max_users": 10 },
  "issuedAt": "2026-11-08T10:00:00+07:00",
  "ttlSeconds": 300
}
```

- Ngày lịch dùng `YYYY-MM-DD`, thời điểm dùng ISO 8601 có offset (theo quy ước `clinic-date`).
- Cờ mới của TH Clinic cần thêm vào `FEATURE_FLAGS` của Ecosystem: `ALLOW_ASSISTANT`, `ALLOW_INVENTORY`, `ALLOW_MOBILE` (tên chốt lúc làm story E1).
- Quyền hiệu lực phía TH Clinic = quyền hiện có **giao** cờ gói (Invariant 2 của Ecosystem). Lỗi trả `403 ERR_PLAN_UPGRADE_REQUIRED`.

## 6. Cấu hình hệ thống trong TH Clinic (mới)

Menu "Cấu hình hệ thống" nằm cuối menu, chỉ OWNER thấy ở giai đoạn 1:
- **Thông tin doanh nghiệp** (tên, loại hình đọc từ entitlement, không sửa).
- **Quy trình** (chỉ khi `CLINIC`): 5 chặng Tiếp đón, **Khám (bắt buộc)**, Cận lâm sàng (cần cờ `ALLOW_SUBCLINICAL`), Thu ngân, Cấp thuốc; 3 mẫu Đầy đủ / Gọn / Express. Mặc định của TH Clinic hiện tại là **Express** (đúng hành vi đang chạy: khám, kê toa, hoàn thành thì trừ kho).
- Giai đoạn 1: lưu cấu hình, hiển thị, ghi audit. **Chưa** ẩn/hiện chức năng theo chặng, vì các chặng đó chưa tồn tại.
- Dữ liệu mới: một bảng cấu hình tenant duy nhất (một dòng), không lưu dữ liệu tính lại được, ghi `AuditEvent` khi đổi.

Quy tắc hình dạng (lấy từ `STAGE_RULES` của Ecosystem): `CLINIC` bắt buộc chặng Khám, cấm chặng Bán hàng; `PHARMACY` bắt buộc Bán hàng, cấm Tiếp đón/Khám/Cận lâm sàng/Cấp thuốc.

## 7. Stories đề xuất

### Phía Ecosystem (repo `EcosystemClinic`)

| Story | Nội dung | Tiêu chí nghiệm thu chính |
|---|---|---|
| E1 | API `GET /entitlement` + khóa dịch vụ + cờ gói mới | Trả đúng trạng thái/cờ/hạn ngạch của tenant gọi; khóa sai trả 401; không lộ dữ liệu tenant khác |
| E2 | Bỏ cron khỏi luồng chính, thêm API đổi trạng thái thủ công | Chỉ chuyển hợp lệ; bắt buộc lý do; ghi `subscription_events` + `audit_logs`; chuyển sai trả lỗi rõ |
| E3 | Nhãn "Quá hạn N ngày" + bộ lọc ở danh sách tenant | Tính lúc xem; không đổi trạng thái; có test theo múi giờ `Asia/Ho_Chi_Minh` |
| E4 | Đăng ký tenant TH Clinic (`CLINIC`, gói mặc định) | Có tenant + owner; `business_type` không sửa được sau khi tạo |

### Phía TH Clinic (repo này)

| Story | Nội dung | Tiêu chí nghiệm thu chính |
|---|---|---|
| T1 | Client entitlement + cache + cấu hình (`ECOSYSTEM_URL`, khóa dịch vụ, TTL) | Gọi lỗi thì dùng cache còn hạn; cache hết hạn và không gọi được thì giữ chế độ hiện tại + log cảnh báo; không log khóa |
| T2 | Chế độ chỉ đọc khi `SUSPENDED` / `ARCHIVED` | Mọi route ghi (patients, visits, inventory, assistant) trả lỗi chuẩn, đọc vẫn dùng được; ledger/FEFO/idempotency không đổi; test hồi quy flow đăng nhập → trang chủ → đăng xuất |
| T3 | Banner thuê bao (GRACE_PERIOD vàng, SUSPENDED đỏ, còn <= 7 ngày) | Hiện trên mọi trang clinic theo token teal; không hardcode hex; có ở dark theme |
| T4 | Mục "Cấu hình hệ thống" > Thông tin doanh nghiệp + Quy trình (CLINIC) (**đã làm**, `/settings`; chưa có RBAC nên mọi tài khoản đều thấy) | Chỉ OWNER; modal dùng `ModalTitle`; mặc định Express; lưu + audit; `PHARMACY` không thấy mục Quy trình |
| T5 | Cờ gói chặn tính năng (Trợ lý AI trước; **đã làm cho `ALLOW_ASSISTANT`**, `ALLOW_INVENTORY` và `ALLOW_MOBILE` chưa nối) | Cờ tắt thì ẩn FAB/route và API trả `403 ERR_PLAN_UPGRADE_REQUIRED`; cờ bật hoạt động như cũ |
| T6 | Ánh xạ tài khoản / SSO (chốt phương án ở spike; **đã làm phương án B**, xem ecosystem-spike-t6-tai-khoan.md) | Một người dùng thấy đúng tenant của mình; không tạo đường vòng quanh `AuthSession` hiện có |

### Phía giao diện Super Admin (style TH Clinic)

| Story | Nội dung |
|---|---|
| A1 | Khung admin riêng (route group riêng, không dùng `clinic-shell` có Trợ lý AI), teal/compact |
| A2 | Màn Tenant (danh sách, chi tiết, đổi trạng thái có lý do, nhật ký) |
| A3 | Màn Gói cước (phiên bản N+1) và Đối soát thanh toán |

Thứ tự đề xuất: E1 → T1 → T2 → T3 → E2 → E3 → E4 → T4 → T5 → spike T6 → A1 → A2 → A3. Rủi ro lớn nhất: T2 (chỉ đọc phải phủ mọi đường ghi) và T6 (trộn hai hệ thống tài khoản).

## 8. Rủi ro và điểm cần human gate

- **Chính sách AppSheet:** AppSheet vẫn là production source of truth cho đến khi nghiệm thu từng giai đoạn migration; tích hợp này không được dual-write dữ liệu production.
- **Khóa nhầm phòng khám:** chế độ chỉ đọc chạm vào luồng khám đang chạy; cần quyết định nghiệp vụ về thời gian chờ và người được mở khóa khẩn cấp (chủ phòng khám).
- **Mô hình "mỗi tenant một DB":** nếu sau này cần chung DB thì mới làm giai đoạn 2 (tenant_id + RLS ~40 bảng, unique theo tenant, đường dẫn tệp theo tenant). Đây là thay đổi lớn, cần spec riêng.
- **Khác biệt quyền:** danh mục quyền Ecosystem (`visit.examine`, `stock.receive`...) khác quyền TH Clinic (`stock.cost.read`, `document.confirm`...). Giai đoạn 1 **không** thay RBAC của TH Clinic, chỉ giao với cờ gói.
- **Tài liệu Ecosystem tự mâu thuẫn** ở kiểu dữ liệu số lượng (xem Q4), cần sửa bên đó.

## 9. Việc chưa xác minh

Mới đọc tài liệu BMAD, ADR, `packages/shared` và cấu trúc thư mục của Ecosystem; chưa đọc từng file code của `apps/api`/`apps/web`, chưa chạy thử. Hợp đồng entitlement (mục 5) và tên cờ mới là đề xuất, chưa có trong Ecosystem.

## 10. Cập nhật 2026-11-10: cấu trúc menu Cấu hình hệ thống

Menu "Cấu hình hệ thống" gồm 4 tab (mỗi tab một đường dẫn): Thông tin doanh nghiệp (kèm Quy trình khám), Chi nhánh, Nhân viên (gộp màn Tài khoản của T6), Vai trò. Chi nhánh và Vai trò là **bản chỉ xem** đọc từ Ecosystem (hướng 1); TH Clinic chưa có thực thể chi nhánh (Q10) và chưa áp quyền theo vai trò. Đa chi nhánh thật (thêm `branch_id` vào dữ liệu nghiệp vụ và giới hạn theo chi nhánh của nhân viên) và RBAC thật vẫn là việc riêng, cần spec.
