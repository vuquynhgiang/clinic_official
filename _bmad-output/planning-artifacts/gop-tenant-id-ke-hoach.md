---
title: 'Kế hoạch gộp database theo tenant_id (thay cho mỗi tenant một database)'
type: 'planning'
created: '2026-11-21'
status: 'draft - chờ duyệt, chưa làm'
---

# Gộp TH Clinic về một database dùng `tenant_id`

## 1. Hiện trạng và mục tiêu

- **Hiện trạng (Q2 của `ecosystem-integration-giai-doan-1.md`):** mỗi phòng khám một database và một bản web riêng; TH Clinic không có `tenant_id`. Dựng phòng khám mới = tạo database, migrate, cấp khóa dịch vụ, triển khai bản web mới, điền biến môi trường (làm tay).
- **Mục tiêu:** một database và một lần triển khai phục vụ nhiều phòng khám, tách dữ liệu bằng `tenant_id` + phân quyền theo dòng (RLS) của Postgres. Thêm phòng khám mới chỉ là thêm một dòng cấu hình.
- **Số liệu từ repo:** 74 bảng (`prisma/schema.prisma`), 59 `@unique` + 13 `@@unique`, 72 `@@index`, 4 bảng một dòng (`TenantSettings`, `PrintIdentity`, `NationalRxSettings`, `PatientAppSyncState`), 4 bảng cấp mã theo ngày (`QueueNumberSequence`, `PatientCodeSequence`, `InventoryDocumentCodeSequence`, `PharmacySaleSequence`), 52 migration, 134 route API, 218 chỗ gọi `getPrismaClient()` ở 69 file, 12 file dùng SQL thô, 97 file test, ~15 file dùng kho tệp.

## 2. Hướng thiết kế đề xuất (cần duyệt)

1. **Bản duy nhất cho mọi tenant.** `tenant_id uuid NOT NULL` trên mọi bảng thuộc phòng khám, dùng chính `tenantId` của Ecosystem.
2. **RLS là chốt chặn cuối** (không chỉ lọc ở code): mỗi bảng có policy `tenant_id = current_setting('app.tenant_id')::uuid`; ứng dụng kết nối bằng vai trò **không phải chủ bảng, không BYPASSRLS** (chủ bảng bỏ qua RLS).
3. **Cột `tenant_id` có DEFAULT = `current_setting('app.tenant_id')::uuid`** để các câu INSERT hiện có tự điền, giảm số chỗ phải sửa code.
4. **Một điểm chặn duy nhất:** `getPrismaClient()` trả client mở rộng (Prisma extension) bọc mỗi thao tác trong transaction ngắn chạy `set_config('app.tenant_id', ..., true)`; tenant lấy từ `AsyncLocalStorage` do proxy/route đặt. SQL thô đi cùng kết nối nên cũng bị RLS ràng buộc.
5. **Bảng dùng chung (không có `tenant_id`):** danh mục toàn quốc `Province`, `Ward`, `Icd10Chapter`, `Icd10Code` (cần rà thêm từng bảng ở bước 0).
6. **Cấp mã theo tenant:** các bảng `*Sequence` đưa `tenant_id` vào khóa chính; mã `PK<ddMMyy>-<NNN>` vẫn do backend cấp trong transaction.
7. **Tài khoản:** `doctor_accounts.username` duy nhất theo tenant; đăng nhập xác định tenant (tên miền phụ hoặc ô "mã phòng khám"); app mobile đưa tenant vào phiên Bearer.
8. **Cấu hình theo tenant chuyển từ biến môi trường vào dữ liệu:** khóa dịch vụ Ecosystem (mã hóa), `PATIENT_API_URL`, bật/tắt trợ lý (`ASSISTANT_ENABLED`), kho tệp (tiền tố theo tenant). Cờ gói vẫn đọc từ Ecosystem, lưu đệm **theo tenant**.
9. **Dữ liệu cũ chuyển bằng INSERT, không UPDATE:** `inventory_ledger` có trigger chặn `UPDATE`/`DELETE` nên không gắn `tenant_id` tại chỗ; sao chép sang database mới kèm `tenant_id` (đúng chính sách chỉ ghi thêm).

## 3. Các bước và ước tính công

Ước tính cho **một lập trình viên đã quen repo**, tính theo ngày làm việc, sai số khoảng ±30%. Chưa gồm thời gian chờ duyệt, chạy thử trên dữ liệu thật.

| # | Bước | Nội dung chính | Ngày |
|---|---|---|---|
| 0 | Chốt quyết định và thử nghiệm kỹ thuật | Cách xác định tenant (tên miền phụ hay mã phòng khám); phân loại 74 bảng (chung / của tenant); username duy nhất theo tenant hay toàn cục; luồng mobile; **spike 2 ngày** chứng minh Prisma + PrismaPg + RLS + `set_config` chạy đúng và đo chi phí thêm | 3-4 |
| 1 | Nền tảng tenant | `AsyncLocalStorage` ngữ cảnh tenant, Prisma extension, vai trò DB không bỏ qua RLS, công cụ sinh migration (thêm cột + chỉ mục + policy), bộ kiểm thử hai tenant | 5-7 |
| 2 | Lược đồ | `tenant_id` cho các bảng của tenant; sửa 72 chỉ mục và 72 ràng buộc duy nhất thành duy nhất theo tenant; 4 bảng một dòng và 4 bảng cấp mã thành theo tenant; viết migration và kiểm tra trên bản sao | 8-12 |
| 3 | Mã nguồn | 12 file SQL thô; cấp mã (`document-code-sequence`, hàng đợi, mã bệnh nhân, bán thuốc); kho tệp có tiền tố tenant; xác thực, phiên và cookie; trợ lý AI và nháp; báo cáo; đồng bộ app bệnh nhân (khóa và trạng thái theo tenant); entitlement theo tenant; chuyển cấu hình môi trường vào dữ liệu | 10-15 |
| 4 | Kiểm thử | Hàm `withTenant` cho 97 file test; **bộ test cách ly tự sinh từ lược đồ** (mỗi bảng: tenant A ghi, tenant B đọc phải 0 dòng); kiểm bất biến sổ cái (tổng `inventory_ledger` = `stock_by_location`) với nhiều tenant; cập nhật reset database và CI | 8-12 |
| 5 | Định tuyến và ứng dụng khách | `proxy.ts`, tên miền phụ/wildcard trên Vercel, màn đăng nhập theo tenant, app mobile (`apps/mobile`) chọn/ghi nhớ tenant | 3-5 |
| 6 | Chuyển dữ liệu và chuyển đổi | Script sao chép từng database (Demo, Việt Mỹ) vào database gộp kèm `tenant_id`; đổi khóa tệp; đối chiếu số dòng, số dư tồn, mã phiếu; **diễn tập trên bản sao**; khung giờ dừng; kế hoạch quay lại (giữ database cũ ở chế độ chỉ đọc) | 5-8 |
| 7 | Củng cố vận hành | Xuất/xóa dữ liệu theo tenant, sao lưu, giới hạn tốc độ theo tenant, giám sát, rà soát bảo mật (rò RLS, `set_config` rò qua pool kết nối) | 3-5 |
| | **Tổng** | | **45-68 ngày công** |

Quy đổi: một lập trình viên khoảng **9-14 tuần lịch**; hai người song song (bước 3 và 4 chia được) khoảng **6-9 tuần**; cộng thêm **20-30% dự phòng**. Việc giữ trọn bộ test hiện có chạy xanh trong suốt quá trình là điều kiện của mọi bước.

## 4. Rủi ro chính và cách giảm

| Rủi ro | Mức | Giảm |
|---|---|---|
| Quên policy ở một bảng, lộ chéo tenant | Cao | RLS ở tầng DB cho mọi bảng + test cách ly tự sinh (bước 4) chạy trong CI, chặn bảng mới không có policy |
| `set_config` rò sang request khác qua pool kết nối | Cao | Chỉ dùng `set_config(..., true)` trong transaction; test song song nhiều tenant; bước 0 đo thử |
| Vai trò DB là chủ bảng hoặc BYPASSRLS nên RLS không có tác dụng | Cao | Vai trò ứng dụng riêng; test khẳng định RLS thật sự chặn |
| Gắn `tenant_id` cho `inventory_ledger` bị trigger chặn | Trung bình | Chuyển bằng INSERT vào database mới, không UPDATE |
| Hiệu năng giảm do transaction ngắn và policy | Trung bình | Đo ở spike; chỉ mục bắt đầu bằng `tenant_id`; thử với dữ liệu lớn |
| Sai lệch mã phiếu và sổ cái lúc chuyển | Trung bình | Đối chiếu tự động trước và sau, diễn tập trên bản sao |
| Một tenant tải nặng làm chậm tất cả | Trung bình | Giới hạn theo tenant, truy vấn có timeout, theo dõi |
| Mobile/app cũ đang dùng địa chỉ riêng từng phòng khám | Thấp | Giữ địa chỉ cũ chuyển hướng trong giai đoạn chuyển tiếp |

## 5. Lộ trình giảm rủi ro (khuyến nghị)

1. **Bước 0** trước, rồi dừng xem kết quả spike và quyết định tiếp.
2. **Chạy hai chế độ song song:** code mới hỗ trợ cả "database riêng" lẫn "database gộp" (cùng một mã nguồn); tenant **mới** vào database gộp, tenant cũ giữ nguyên.
3. Chỉ chuyển Demo và Việt Mỹ (bước 6) sau khi bộ test cách ly và bất biến sổ cái ổn định một thời gian.

## 6. Việc chưa biết (cần làm rõ ở bước 0)

- Có bao nhiêu bảng nữa cần coi là dữ liệu dùng chung (rà từng bảng, chưa đọc hết ở lần lập kế hoạch này).
- Số lượng truy vấn SQL thô và tương tác với transaction `Serializable` của kho (ghi sổ cái và cập nhật số dư trong một transaction) khi thêm `set_config`.
- Cách đăng nhập mong muốn cho mobile và cho nhân viên làm việc ở nhiều phòng khám.
- Mức tải dự kiến (số phòng khám, số lượt khám mỗi ngày) để chọn cỡ máy chủ Postgres.

## 7. Điều kiện hoàn thành

- Mỗi bảng đều được phân loại và có policy RLS hoặc được ghi là dùng chung.
- Test cách ly cho mọi bảng của tenant chạy xanh trong CI.
- Bất biến sổ cái đúng với nhiều tenant; toàn bộ test hiện có xanh.
- Demo và Việt Mỹ chạy trên database gộp với số liệu đối chiếu khớp và đường quay lại đã thử.

## 8. Đăng nhập theo tên miền riêng của từng phòng khám

Làm được và là cách xác định tenant được khuyến nghị (thay cho ô "mã phòng khám").

- **Bảng ánh xạ:** `tenant_domains (domain duy nhất, tenant_id, là_tên_miền_chính, đã_xác_minh)`. `proxy.ts` đọc `Host` của request, tra ra `tenant_id`, đặt vào ngữ cảnh tenant (bước 1). Host lạ hoặc chưa xác minh thì trả 404, không bao giờ tin tenant do client gửi lên (header, tham số).
- **Hai kiểu tên miền:** tên miền phụ mặc định `<slug>.<tên-miền-hệ-thống>` (cấp ngay khi tạo tenant) và tên miền riêng của phòng khám (CNAME về hệ thống, xác minh DNS, chứng chỉ HTTPS tự cấp).
- **Phiên đăng nhập tách theo tên miền:** cookie gắn theo host nên phòng khám này không dùng chung phiên với phòng khác. Đây cũng là lý do đặt tên người dùng duy nhất theo tenant được (hai phòng khám cùng có `bs1`).
- **Liên kết trong email, mã QR, trang in** phải dựng bằng đúng tên miền của tenant, không dùng địa chỉ chung.
- **App mobile** (`apps/mobile`): mỗi phòng khám có địa chỉ gốc riêng; app cần màn chọn hoặc nhập tên miền/mã phòng khám lần đầu rồi ghi nhớ.
- **Vercel:** một dự án gắn được nhiều tên miền; cần kiểm tra giới hạn số tên miền và hỗ trợ tên miền phụ wildcard theo gói Vercel đang dùng, và có thể thêm tên miền bằng API khi tạo tenant.
- **Chạy trên máy:** dùng `<slug>.localhost:3000` (trình duyệt tự phân giải, không cần sửa hosts).
- **Công thêm:** bước 5 đã tính 3-5 ngày cho định tuyến; thêm khoảng **3-5 ngày** cho bảng tên miền, xác minh DNS, quy trình cấp tên miền khi tạo tenant (nối Ecosystem và Vercel) và kiểm thử Host giả mạo. Tổng kế hoạch tăng lên khoảng 48-73 ngày công.
