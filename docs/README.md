# Tài liệu kỹ thuật TH Clinic

Tài liệu dành cho developer làm việc trên codebase Web/PostgreSQL của TH Clinic. Nội dung phản ánh code tại nhánh `fix/document-code-sequence` (commit `cea8d79`, 2026-09-25).

## Bối cảnh

TH Clinic đang chuyển dần từ AppSheet/Google Sheets sang ứng dụng Next.js + PostgreSQL. Trong giai đoạn chuyển đổi:

- **AppSheet/Google Sheets vẫn là production source of truth.** Ứng dụng này chưa dual-write dữ liệu production.
- Các endpoint ghi tồn kho (`/api/inventory/ledger`, `/operations` và các phiếu kiểm kê/chuyển kho/xuất kho) **bị chặn khi `NODE_ENV=production`**.
- Kiến trúc hệ thống cũ và quy tắc migrate: [`thclinic.md`](../thclinic.md). Kế hoạch tồn kho, Definition of Done và test case: [`TH_Clinic_KeHoach_TrienKhai_TonKho.md`](../TH_Clinic_KeHoach_TrienKhai_TonKho.md).

## Mục lục

| Tài liệu | Nội dung |
|---|---|
| [architecture.md](architecture.md) | Stack, cấu trúc thư mục, bounded context, đường đi của request (proxy → guard → service → repository), nhiều tenant, xác thực, phân quyền và gói cước, transaction, idempotency, retry, tích hợp |
| [kien-truc-he-sinh-thai.md](kien-truc-he-sinh-thai.md) | Kiến trúc toàn hệ sinh thái: TH Clinic, Ecosystem API, patient-api, hợp đồng giữa các backend |
| [data-model.md](data-model.md) | Các bảng theo nhóm nghiệp vụ, ràng buộc và trigger ở database, migration |
| [inventory.md](inventory.md) | Ledger và số dư tồn, phiếu nhập/kiểm kê/chuyển kho/xuất kho, operation và correction, cấp mã phiếu, FEFO, cảnh báo, báo cáo |
| [inventory-flows.md](inventory-flows.md) | Luồng quản lý kho theo màn hình: menu → route → API → điều gì xảy ra ở backend, cho từng nghiệp vụ kho |
| [clinical.md](clinical.md) | Hồ sơ bệnh nhân, lượt khám, toa thuốc |
| [assistant.md](assistant.md) | Trợ lý AI chat cho nghiệp vụ kho: phạm vi hiện tại (chỉ đọc), tool, quyền, audit, cấu hình, cách thêm tool/gợi ý |
| [api.md](api.md) | Danh sách endpoint, định dạng lỗi, header idempotency |
| [development.md](development.md) | Cài đặt local, biến môi trường, kiểm thử, migration, quy ước code (đặc biệt là ngày giờ) |

## Quy tắc không được phá vỡ

Các quy tắc này được áp dụng cả ở code lẫn database. Chi tiết nằm trong [`AGENTS.md`](../AGENTS.md).

1. Mọi biến động tồn kho đi qua `inventory_ledger`. Không ghi thẳng vào `stock_by_location` ngoài luồng ghi ledger.
2. `inventory_ledger` là append-only; database có trigger chặn `UPDATE` và `DELETE`. Sửa sai phải đi qua correction (bút toán đảo).
3. Ghi ledger và cập nhật số dư phải nằm trong **cùng một transaction**.
4. Mọi thao tác ghi có thể retry đều phải idempotent (idempotency key cộng request hash).
5. Ngày lịch là `YYYY-MM-DD`, không kèm timezone; "hôm nay" do backend xác định theo `Asia/Ho_Chi_Minh`.
