<!-- bmad:context -->
<!-- Verified 2026-09-19 against b55c8a7. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->

## TH Clinic

Hệ thống quản lý phòng khám đang chuyển dần từ AppSheet/Google Sheets sang Web/PostgreSQL. Slice hiện tại là Next.js/Prisma/PostgreSQL cho INV-001 Inventory Ledger; kiến trúc hiện trạng và đích đến nằm trong `thclinic.md`, kế hoạch tồn kho nằm trong `TH_Clinic_KeHoach_TrienKhai_TonKho.md`, artifact BMAD trong `_bmad-output/`.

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
- Inventory mutation path: `src/server/inventory/application/post-ledger-entry.ts` và `src/server/inventory/adapters/prisma-inventory-repository.ts`
- HTTP entry point: `src/app/api/inventory/ledger/route.ts`; schema/migration: `prisma/`

## Running and verifying

- Dùng Node.js 24.11.x (`.nvmrc`); `docker compose up -d db db-test` khởi động PostgreSQL development/test.
- `npm test` chỉ chạy sau khi `.env.test` trỏ tới local database `thclinic_test`; guard sẽ chặn URL development/production trước migration và reset.
- Kiểm tra bằng `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; test integration dùng PostgreSQL thật.
- Dùng `bmad-project-context` để refresh block này sau thay đổi lớn về package, database migration hoặc CI.

## Conventions that differ from defaults

- Không lưu các cột dereference hoặc dữ liệu có thể tính lại; dùng quan hệ, truy vấn hoặc backend computation.
- Mỗi lần đóng phiên nhập kho phải idempotent, không được phát sinh ledger trùng khi retry.
- Chọn lô xuất kho theo FEFO và kiểm tra đủ tồn tại vị trí trước khi ghi ledger.
- Thay đổi tồn kho và cập nhật số dư phải nằm trong cùng database transaction.

<!-- /bmad:context -->
