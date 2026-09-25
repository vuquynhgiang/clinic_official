# Code Review toàn dự án TH Clinic — 2026-09-24

- **Phạm vi:** schema Prisma và migration, luồng ghi tồn kho (ledger, phiếu nhập, kiểm kê/chuyển kho/xuất kho, operation), auth/session, lâm sàng (lượt khám, toa thuốc). Tổng khoảng 7.000 dòng trong `src/`.
- **Commit review:** `8b5bb98` trên nhánh `main`.
- **Phương pháp:** đọc code tĩnh.

## Giới hạn xác minh

Chưa chạy được `npm run lint`, `npm run typecheck`, `npm test` hay `npm run build`, vì:

- chưa cài `node_modules`;
- máy review dùng Node 22.22.2, trong khi dự án yêu cầu Node 24.11.x;
- Docker không chạy, nên không có PostgreSQL development/test.

Các finding dưới đây được rút ra từ đọc code. Những mục có ghi **"cần xác minh"** cần có test trước khi sửa.

## Điểm tốt

- Kiến trúc domain → application → adapter tách rõ ràng.
- Mọi biến động tồn kho đi qua `postLedgerEntryInTransaction`. Số dư `stock_by_location` được cập nhật trong cùng transaction, dùng `UPDATE ... WHERE qty_on_hand + delta >= 0` để chặn tồn âm.
- Transaction chạy ở mức Serializable. Idempotency key luôn đi kèm request hash.
- Mọi API ghi đều kiểm tra session. Các thao tác lâm sàng và tồn kho đều ghi audit event.
- Password hash bằng scrypt và so sánh bằng `timingSafeEqual`. Session token chỉ lưu dạng hash SHA-256. Cookie có `HttpOnly` và `SameSite=Lax`, thêm `Secure` ở production.
- Test guard chặn chạy test trên database không phải `thclinic_test` local.

## Findings

Bảng tóm tắt; chi tiết từng mục nằm ở các phần bên dưới.

| # | Mức độ | Tóm tắt | File chính |
|---|--------|---------|------------|
| 1 | Nghiêm trọng | Ledger chỉ append-only ở tầng ứng dụng, database không chặn UPDATE/DELETE | `prisma/migrations/` |
| 2 | Nghiêm trọng (cần xác minh) | Ngày phiếu nhập và hạn dùng phụ thuộc timezone server, có thể lưu lùi 1 ngày | `src/server/inventory/application/inventory-receipt-input.ts` |
| 3 | Nghiêm trọng | Phiếu kiểm kê/chuyển kho/xuất kho không retry khi xung đột transaction | `src/server/inventory/adapters/prisma-inventory-document-repository.ts` |
| 4 | Nghiêm trọng | Retry của phiếu nhập bỏ sót lỗi serialization dạng `P2010`/`40001` | `src/server/inventory/application/close-inventory-receipt.ts` |
| 5 | Trung bình | Mã phiếu nhập được cấp ngoài transaction; tạo phiếu nhập không có idempotency | `src/app/api/inventory/receipts/route.ts` |
| 6 | Trung bình | Ngày mặc định của phiếu kho dùng UTC, trong khi preview mã dùng giờ Việt Nam | `src/server/inventory/domain/inventory-document-command.ts` |
| 7 | Trung bình | Danh sách phiếu nhập không phân trang | `src/app/api/inventory/receipts/route.ts` |
| 8 | Trung bình | `Prescription.totalAmountVnd` là dữ liệu tính lại được nhưng vẫn lưu; phép nhân có thể tràn `Int` | `prisma/schema.prisma`, `src/server/clinical/adapters/` |
| 9 | Nhẹ | `POST /api/inventory/ledger` không có auth, lấy `performedBy` từ body | `src/app/api/inventory/ledger/route.ts` |
| 10 | Nhẹ | Hai migration trùng timestamp | `prisma/migrations/20260920000001_*` |
| 11 | Nhẹ | Unique index của lô cho phép trùng lô có `expired_date` NULL | `prisma/migrations/20260920000009_lot_expiry_variants/` |
| 12 | Nhẹ | Nhiều dòng code rất dài, khó review diff | nhiều file |

---

### 1. Ledger chỉ append-only ở tầng ứng dụng — Nghiêm trọng

> **Trạng thái:** đã sửa, chưa chạy test. Thêm migration `20260924000026_inventory_ledger_append_only`, chuyển reset ledger trong test sang `TRUNCATE`, thêm test trong `database-constraints.integration.test.ts`.

**Hiện trạng:** Không migration nào tạo trigger chặn `UPDATE`/`DELETE` trên `inventory_ledger`, và cũng không `REVOKE` quyền tương ứng. Trigger duy nhất liên quan đến ledger (`enforce_inventory_operation_ledger_guard`, migration `20260920000016`) chỉ kiểm tra loại biến động có khớp với loại operation hay không.

**Rủi ro:** Một script, một lần sửa dữ liệu tay hoặc một bug trong code tương lai có thể sửa hoặc xóa lịch sử kho mà không để lại dấu vết. Điều này vi phạm policy "`INVENTORY_LEDGER` là append-only" trong AGENTS.md.

**Đề xuất:**
- Tạo migration với trigger `BEFORE UPDATE OR DELETE ON inventory_ledger FOR EACH ROW` để `RAISE EXCEPTION`.
- Chuyển reset trong `tests/inventory/test-database.ts` từ `deleteMany` sang `TRUNCATE ... CASCADE`. Trigger theo từng dòng không chặn `TRUNCATE`.
- Thêm test xác nhận `UPDATE` và `DELETE` trên ledger đều bị từ chối.

### 2. Ngày phiếu nhập phụ thuộc timezone server — Nghiêm trọng (cần xác minh)

> **Trạng thái:** đã sửa, chưa chạy vitest. Phiếu nhập dùng `src/shared/clinic-date.ts`. Đã thêm unit test `tests/shared/clinic-date.test.ts` và integration test đọc lại ngày từ DB trong `inventory-receipt-route.integration.test.ts`. Quy ước ngày giờ đã ghi vào AGENTS.md. Riêng `@default(now())` trên các cột `@db.Date` chưa đổi, vì code luôn truyền giá trị.

**Hiện trạng:** Các hàm `todayAtMidnight()` và `parseDateOnly()` trong `inventory-receipt-input.ts` dựng ngày theo giờ local bằng `new Date(year, month - 1, day)`. Trong khi đó, các cột `receipt_date` và `expired_date` có kiểu `@db.Date`, và Prisma serialize `DateTime` theo UTC. Máy review đang ở UTC+7 (`Asia/Bangkok`).

**Hệ quả dự kiến:**
- Ngày `2026-09-24` local tương đương `2026-09-23T17:00:00Z`, nên có thể được lưu thành `2026-09-23`.
- `receiptPrefix()` trong `receipts/route.ts` dùng `getDate()` local nên sinh mã `NK240926-...`. Mã phiếu và ngày lưu vì vậy lệch nhau.
- Khi xác nhận phiếu, phép so `line.expiredDate < todayAtMidnight()` (`prisma-inventory-receipt-repository.ts:41`) so một ngày đọc từ DB (UTC 00:00) với nửa đêm giờ local. Kết quả có thể lệch 1 ngày, và lô hết hạn đúng hôm nay có thể bị từ chối.
- Mã lô mặc định từ `defaultLotNumber()` cũng dựa trên giờ local.

**Đề xuất:**
- Viết integration test tạo phiếu nhập có `receiptDate` cụ thể, đọc lại từ DB và so chuỗi `YYYY-MM-DD`.
- Nếu lỗi được xác nhận, thống nhất theo quy ước mà các module phiếu kho và lâm sàng đang dùng: lấy ngày theo `Asia/Ho_Chi_Minh` rồi dựng `new Date("YYYY-MM-DDT00:00:00.000Z")`, và dùng `getUTC*` khi sinh mã.
- Kiểm tra lại dữ liệu phiếu nhập đã tạo trong môi trường dev.

### 3. Phiếu kiểm kê/chuyển kho/xuất kho không retry — Nghiêm trọng

> **Trạng thái:** đã sửa, chưa chạy vitest. Thêm `withTransactionRetry` trong `post-ledger-entry.ts`. Bốn thao tác ghi của `PrismaInventoryDocumentRepository` và thao tác sửa phiếu nhập đều retry.

**Hiện trạng:** Ledger đơn lẻ, adjustment, operation và phiếu nhập đều có vòng retry 3 lần cho lỗi serialization. Riêng `PrismaInventoryDocumentRepository` (các hàm `create`, `update`, `cancel`, `confirm`) chạy Serializable nhưng không retry.

**Rủi ro:** Khi hai người thao tác cùng lúc, lỗi `P2034` (serialization failure) hoặc `P2002` (trùng mã phiếu do `nextCode()` dùng `count + 1`) rơi xuống `errorResponse` và trả về `500 INTERNAL_ERROR`. Nếu lỗi xảy ra lúc xác nhận phiếu, người dùng sẽ không biết tồn kho đã được ghi hay chưa. Dữ liệu vẫn an toàn nhờ transaction rollback và idempotency.

**Đề xuất:** Bọc các hàm ghi bằng vòng retry dùng `isRetryableTransactionError`, giống `inventory-operation-service.ts`.

### 4. Retry phiếu nhập chưa đủ điều kiện — Nghiêm trọng

> **Trạng thái:** đã sửa, chưa chạy vitest. `retryableInventoryReceiptTransaction` giờ gọi `isRetryableTransactionError`. Có unit test `tests/inventory/transaction-retry.test.ts`.

**Hiện trạng:** `retryableInventoryReceiptTransaction()` chỉ nhận `P2002` và `P2034`. Hàm `isRetryableTransactionError()` trong `post-ledger-entry.ts` còn xử lý thêm `P2010` với `driverAdapterError.cause` là `TransactionWriteConflict` hoặc `40001`. Đây là dạng lỗi thực tế khi dùng `@prisma/adapter-pg`.

**Đề xuất:** Thay hàm riêng bằng `isRetryableTransactionError`.

### 5. Cấp mã phiếu nhập ngoài transaction, tạo phiếu không idempotent — Trung bình

> **Trạng thái:** đã sửa, chưa chạy vitest.
> - Migration `20260924000027_document_code_sequences` thêm bảng `inventory_document_code_sequences`, seed từ các mã hiện có, và thêm cột idempotency cho `inventory_receipts`.
> - Cả 4 loại phiếu cấp mã trong transaction tạo phiếu. Transaction tạo phiếu chạy Read Committed, để các request tạo đồng thời xếp hàng chờ lock dòng sequence thay vì lỗi serialization.
> - Tạo phiếu nhập nhận `Idempotency-Key`, và UI gửi key này.
> - Còn lại: khi sửa phiếu nháp sang ngày khác, mã cũ vẫn giữ prefix của ngày ban đầu. Cách xử lý này có từ trước.

**Hiện trạng:**
- `POST /api/inventory/receipts` gọi `nextReceiptCode()` trước `$transaction`. Hai request đồng thời nhận cùng mã, và request thứ hai bị trả lỗi 409 "Mã phiếu đã tồn tại, vui lòng dùng mã khác". Người dùng không thể tự chọn mã, vì mã do backend cấp.
- Tạo phiếu nhập không nhận `Idempotency-Key` như ba loại phiếu còn lại. Double-click hoặc retry mạng sẽ sinh hai phiếu nháp.
- Cả phiếu nhập và phiếu kho đều sinh mã bằng `count(startsWith prefix) + 1`. Cách này dễ va chạm khi chạy đồng thời.

**Đề xuất:**
- Dùng một bảng sequence theo (loại phiếu, ngày), tăng số bằng `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` trong cùng transaction tạo phiếu. Mẫu `PatientCodeSequence` đã có sẵn trong dự án.
- Thêm idempotency cho việc tạo phiếu nhập.

### 6. Ngày mặc định của phiếu kho lệch với preview — Trung bình

> **Trạng thái:** đã sửa, chưa chạy vitest. `dateValue()` mặc định dùng `clinicTodayDate()`. Có unit test trong `tests/shared/clinic-date.test.ts`.

**Hiện trạng:** Khi client không gửi ngày, `dateValue()` dùng `new Date()` (giờ hiện tại theo UTC). `codePrefix()` lấy ngày bằng `getUTC*`. Trong khi đó `list()` và `parseCodeDate()` preview mã theo ngày `Asia/Ho_Chi_Minh`.

**Hệ quả:** Từ 0h đến 7h sáng giờ Việt Nam, phiếu được tạo với mã và ngày của hôm trước, khác với mã đang hiển thị preview.

**Đề xuất:** Dùng `clinicTodayDate()` làm giá trị mặc định trong `dateValue()`.

### 7. Danh sách phiếu nhập không phân trang — Trung bình

**Hiện trạng:** `GET /api/inventory/receipts` dùng `findMany` không có `take`/`skip`, và include toàn bộ lines, location và medicine. Điều này trái convention "pagination khi danh sách có thể tăng" trong AGENTS.md. Ba loại phiếu còn lại đã được phân trang.

**Đề xuất:** Áp dụng cùng contract `page`/`pageSize`/`total`/`totalPages` như `listDocuments`.

### 8. `Prescription.totalAmountVnd` là dữ liệu dẫn xuất — Trung bình

**Hiện trạng:**
- Tổng tiền toa được lưu và cập nhật qua `refreshTotal()`. `toRecord()` của prescription lại tự tính lại từ các dòng, còn `PrismaVisitRepository` đọc giá trị đã lưu. Như vậy có hai source of truth, trái convention "không lưu dữ liệu có thể tính lại".
- `quantityBase * unitPriceVndSnapshot` và tổng tiền đều là `Int` 32-bit (tối đa khoảng 2,1 tỷ). Thuốc giá cao với số lượng lớn có thể làm tràn số.

**Đề xuất:** Chủ nghiệp vụ hoặc Architect cần quyết định có giữ cột tổng hay không. Nếu không giữ, tính tổng trong query hoặc service. Cân nhắc dùng `BigInt` hoặc thêm giới hạn validate cho số lượng và giá.

### 9. Endpoint ledger legacy không có auth — Nhẹ

**Hiện trạng:** `POST /api/inventory/ledger` không kiểm tra session và lấy `performedBy` từ body. Endpoint chỉ bị chặn khi `NODE_ENV === "production"`.

**Rủi ro:** Một môi trường staging hoặc demo chạy ở chế độ development sẽ cho bất kỳ ai ghi ledger với danh tính tùy ý.

**Đề xuất:** Thêm `getCurrentDoctor()` và dùng `doctor.id` làm `performedBy`, hoặc xóa endpoint nếu luồng phiếu đã thay thế hoàn toàn.

### 10. Migration trùng timestamp — Nhẹ

**Hiện trạng:** Hai migration `20260920000001_medicine_specifications` và `20260920000001_medicine_unit_price_update` có cùng timestamp. Thứ tự chạy hiện tại dựa vào thứ tự alphabet của phần tên phía sau.

**Đề xuất:** Không đổi tên migration đã deploy. Chỉ cần ghi chú lại và tránh lặp lại khi tạo migration mới.

### 11. Unique index của lô với hạn dùng NULL — Nhẹ

**Hiện trạng:** Index `lots_medicine_id_lot_number_expired_date_key` được tạo trên cột `expired_date` cho phép NULL. PostgreSQL mặc định coi các giá trị NULL là khác nhau, nên có thể tạo trùng (thuốc, số lô) khi không có hạn dùng, ví dụ qua `prisma-location-lot-repository.ts:36`.

**Đề xuất:** Dùng `NULLS NOT DISTINCT` (PostgreSQL 15 trở lên) hoặc bắt buộc hạn dùng khi tạo lô.

### 12. Định dạng code — Nhẹ

**Hiện trạng:** Nhiều hàm dồn nhiều lệnh trên một dòng rất dài, ví dụ `document-route-helpers.ts`, `postLedgerEntryInTransaction` và `prisma-inventory-document-repository.ts`. Kiểu viết này khó review diff và khó đặt breakpoint.

**Đề xuất:** Thêm Prettier và format toàn bộ trong một commit riêng, không lẫn thay đổi logic.

---

## Thứ tự xử lý đề xuất

1. **Mục 2:** viết test xác nhận lỗi timezone trước, rồi sửa và kiểm tra dữ liệu dev đã tạo.
2. **Mục 1:** thêm trigger append-only; thay đổi nhỏ nhưng bảo vệ policy quan trọng nhất.
3. **Mục 3, 4, 5, 6:** gom thành một story "Cấp mã phiếu bằng sequence và retry transaction thống nhất".
4. **Mục 7, 8:** đưa vào backlog; mục 8 cần chủ nghiệp vụ hoặc Architect quyết định.
5. **Mục 9–12:** dọn dẹp khi thuận tiện.

## Việc cần làm để xác minh

1. Cài Node 24.11.x theo `.nvmrc`, sau đó chạy `npm ci`.
2. Chạy `docker compose up -d db db-test` và tạo `.env.test` trỏ tới `thclinic_test`.
3. Chạy `npm run lint`, `npm run typecheck`, `npm test` và `npm run build`.
4. Chạy regression flow của Epic 1: đăng nhập → Dashboard → mở route clinic → đăng xuất → đăng nhập lại.
