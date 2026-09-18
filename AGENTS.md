<!-- bmad:context -->
<!-- Verified 2026-09-18 against an unversioned workspace. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->

## TH Clinic

Hệ thống quản lý phòng khám đang chuyển dần từ AppSheet/Google Sheets sang Web/PostgreSQL. Kiến trúc hiện trạng và đích đến nằm trong `thclinic.md`; kế hoạch tồn kho nằm trong `TH_Clinic_KeHoach_TrienKhai_TonKho.md`. Artifact BMAD được lưu trong `_bmad-output/`.

## Policy

- Giữ AppSheet/Google Sheets là production source of truth cho đến khi từng giai đoạn migration được nghiệm thu.
- Không sửa cấu trúc 5 bảng production gốc trước khi giai đoạn 0 hoàn tất.
- Không ghi trực tiếp vào `STOCK_BY_LOCATION`; mọi biến động tồn kho phải đi qua `INVENTORY_LEDGER`.
- `INVENTORY_LEDGER` là append-only; không update hoặc delete lịch sử kho.
- Giai đoạn xuất kho từ kê toa phải chạy xác nhận thủ công trước khi bật tự động.

## Where things are

- Kiến trúc và quy tắc migrate: `thclinic.md`
- Kế hoạch tồn kho, Definition of Done và test case: `TH_Clinic_KeHoach_TrienKhai_TonKho.md`
- BMAD planning artifacts: `_bmad-output/planning-artifacts/`
- BMAD implementation artifacts: `_bmad-output/implementation-artifacts/`

## Running and verifying

- Chưa có application code; mọi command build/test phải được xác minh sau khi khởi tạo codebase.
- Dùng `bmad-project-context` để refresh block này sau khi tạo `package.json`, database migration và CI.

## Conventions that differ from defaults

- Không lưu các cột dereference hoặc dữ liệu có thể tính lại; dùng quan hệ, truy vấn hoặc backend computation.
- Mỗi lần đóng phiên nhập kho phải idempotent, không được phát sinh ledger trùng khi retry.
- Chọn lô xuất kho theo FEFO và kiểm tra đủ tồn tại vị trí trước khi ghi ledger.
- Thay đổi tồn kho và cập nhật số dư phải nằm trong cùng database transaction.

<!-- /bmad:context -->
