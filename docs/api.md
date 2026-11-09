# API

Mọi endpoint nằm dưới `src/app/api/` (Next.js route handler, `runtime = "nodejs"`). Request và response đều là JSON, trừ báo cáo CSV.

## Quy ước chung

- **Xác thực:** cookie `thclinic_session`. Mọi endpoint, trừ `POST /api/auth/login`, trả `401 UNAUTHORIZED` nếu không có session hợp lệ.
- **Định dạng lỗi:**
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Thông điệp tiếng Việt cho người dùng" } }
  ```
- **Mã lỗi thường gặp:**

  | HTTP | `code` |
  |---|---|
  | 400 | `VALIDATION_ERROR` |
  | 401 | `UNAUTHORIZED`, `AUTH_ERROR` |
  | 403 | `FORBIDDEN`, `SUBSCRIPTION_READ_ONLY` (thuê bao SUSPENDED/ARCHIVED: mọi API ghi bị `proxy.ts` chặn, GET vẫn dùng được; `/api/auth/*` không bị chặn) |
  | 404 | `NOT_FOUND` |
  | 409 | `CONFLICT`, `IDEMPOTENCY_CONFLICT`, `INSUFFICIENT_STOCK`, `STALE_STOCK`, `DUPLICATE_CANDIDATES`, `OPERATION_CONFLICT`, `DUPLICATE_BARCODE`, `INACTIVE_REFERENCE` |
  | 500 | `INTERNAL_ERROR` (log server chỉ ghi tên lỗi, không ghi dữ liệu) |

- **Idempotency:** xem [architecture.md](architecture.md#idempotency). Thao tác tạo mới trả `201`; khi replay cùng key và cùng payload, phần lớn endpoint trả `200` với kết quả cũ.
- **Ngày lịch:** chuỗi `YYYY-MM-DD`. Thời điểm là ISO 8601 UTC.
- **Chặn production:** các endpoint đánh dấu 🔒 trả `500` khi `NODE_ENV=production`, vì AppSheet vẫn là source of truth.

## Xác thực

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/auth/login` | `{ username, password }` → đặt cookie session, trả `{ doctor: { displayName } }` |
| POST | `/api/auth/logout` | Thu hồi session, xóa cookie, redirect `/login` |
| GET | `/api/auth/session` | `{ authenticated, doctor }` |
| POST | `/api/auth/change-password` | `{ currentPassword, newPassword }` (tối thiểu 12 ký tự); thu hồi các session khác |

## Danh mục thuốc

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/medicines` | Query: `search`, `active` (`active`/`inactive`/`all`), `page`, `pageSize` (≤ 100) |
| POST | `/api/medicines` | Tạo thuốc |
| PATCH | `/api/medicines` | `{ id, ...fields }` để cập nhật; `{ id, active: false }` để ngừng sử dụng |
| GET | `/api/medicines/lookup?barcode=` | Tra thuốc theo barcode của quy cách đang hiệu lực |
| GET | `/api/medicines/specifications?medicineId=` | Lịch sử quy cách |
| POST | `/api/medicines/specifications` | Thêm quy cách (barcode, đơn vị, quy đổi, thời gian hiệu lực) |

## Kho: vị trí và lô

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/locations` | Danh sách vị trí |
| POST | `/api/inventory/locations` | `{ action: "initialize" }`: tạo hoặc kích hoạt 4 tầng `KHO-01-KE-A-T01..04` |
| PATCH | `/api/inventory/locations` | `{ id, active: false }`: ngừng vị trí; báo `CONFLICT` nếu vị trí còn tồn |
| GET | `/api/inventory/lots?medicineId=` | Danh sách lô, sắp theo hạn dùng |
| POST | `/api/inventory/lots` | Tạo lô `{ medicineId, lotNumber, expiredDate, firstReceivedDate? }` |

## Kho: tồn, thẻ kho, cảnh báo, báo cáo

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/stock` | `view` (`location`/`product`), `medicineId`, `lotId`, `locationId`, `search`, `page`, `pageSize` |
| GET | `/api/inventory/stock/card` | Thẻ kho: `medicineId` (bắt buộc), `lotId` + `locationId` (đi cùng nhau), phân trang |
| GET | `/api/inventory/alerts` | Cảnh báo hạn dùng và tồn thấp |
| POST | `/api/inventory/alerts` | `{ lotId, severity }`: đánh dấu đã xem |
| GET | `/api/inventory/reports/stock` | Báo cáo tồn; thêm `format=csv` để xuất CSV |

## Trợ lý AI

Xem [assistant.md](assistant.md).

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/assistant/suggestions` | Gợi ý theo quyền, nhóm theo danh mục, tiêu đề có số liệu sống |
| POST | `/api/assistant/suggestions/{id}/run` | Chạy gợi ý `run`: gọi thẳng tool, không qua LLM. Body tùy chọn `{ conversationId?, title }` để lưu lượt chạy vào lịch sử. Trả `{ card, conversation }` |
| POST | `/api/assistant/uploads` | `multipart/form-data` trường `file` (ảnh JPEG, PNG, WebP, tối đa 8MB). Trả `{ id, fileName }` để gửi kèm chat qua `uploadIds` |
| GET, PATCH | `/api/assistant/drafts/{id}` | Xem hoặc sửa phiếu nháp: `{ header, lines[{ key, quantity, lotNumber, expiryDate, purchasePrice, medicineId, lotId, locationId }], removeKeys[] }` |
| POST | `/api/assistant/drafts/{id}/confirm` | 🔒 (ghi) Xác nhận nháp. Bắt buộc `Idempotency-Key`; `201` lần đầu, `200` khi gửi lặp cùng khóa |
| POST | `/api/assistant/drafts/{id}/cancel` | Hủy nháp |
| GET | `/api/assistant/pending-documents/{kind}/{id}` | Chi tiết phiếu kho đang chờ (`kind` = `receipt` \| `count` \| `transfer` \| `dispatch`): thông tin chung, dòng hàng kèm mã sản phẩm, tổng tiền phiếu nhập (chỉ khi có quyền xem giá vốn). Chỉ đọc |
| POST | `/api/assistant/pending-documents/{kind}/{id}/confirm` | 🔒 (ghi) Duyệt phiếu kho đang nháp ngay trong khung chat, qua đúng service nghiệp vụ hiện có. Bắt buộc `Idempotency-Key`; `201` lần đầu, `200` khi gửi lặp. Phiếu kiểm kê/chuyển/xuất bị chặn ở production như các endpoint phiếu kho |
| POST | `/api/assistant/chat` | Body `{ message, history[], uploadIds[], conversationId? }`. Không có `conversationId` thì tạo cuộc trò chuyện mới. Trả luồng SSE: `conversation` (id, tiêu đề; sự kiện đầu tiên), `tool_call`, `card`, `text`, `error`, `done`. `503` khi `ASSISTANT_ENABLED` chưa `true` hoặc thiếu khóa, `429` khi vượt giới hạn mỗi phút |
| GET | `/api/assistant/conversations` | Lịch sử trò chuyện của chính người dùng (tối đa 50, mới cập nhật nhất trước): `{ items[{ id, title, updatedAt }] }` |
| GET, DELETE | `/api/assistant/conversations/{id}` | Mở cuộc trò chuyện (`{ conversation: { id, title, messages[] } }`, thẻ phiếu nháp được làm mới theo trạng thái hiện tại) hoặc xóa (`204`). Cuộc của người khác trả `404` |

## Kho: phiếu nhập

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/receipts?date=` | Toàn bộ phiếu (chưa phân trang), kèm `nextReceiptCode` preview theo `date` |
| POST | `/api/inventory/receipts` | Tạo `DRAFT`. Header `Idempotency-Key` (tùy chọn). Body `{ receiptDate?, locationId, notes?, lines: [{ medicineId, lotNumber?, expiredDate, quantity, purchasePrice }] }` (đơn giá nhập theo Cái; trị giá dòng = quantity × purchasePrice, tính khi hiển thị; không có giá bán — giá bán thuộc danh mục thuốc) |
| PATCH | `/api/inventory/receipts/:id` | Sửa phiếu `DRAFT` |
| POST | `/api/inventory/receipts/:id/close` | `{ action: "CONFIRM" }` ghi nhập kho; `{ action: "CLOSE" }` đóng phiếu, không ghi tồn |

Mã lỗi riêng khi tạo phiếu nhập: `INVALID_LOCATION`, `INVALID_MEDICINE` (400).

## Kho: phiếu kiểm kê, chuyển kho, xuất kho 🔒 (ghi)

`{kind}` là `count`, `transfers` hoặc `dispatch`.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/{kind}` | `page`, `pageSize` (≤ 100), `search`, `date` (cho `nextCode`) |
| POST | `/api/inventory/{kind}` | Tạo `DRAFT`. Header `Idempotency-Key` (tùy chọn) |
| PATCH | `/api/inventory/{kind}/:id` | Sửa `DRAFT` |
| POST | `/api/inventory/{kind}/:id/cancel` | Hủy `DRAFT` |
| POST | `/api/inventory/{kind}/:id/confirm` | Xác nhận, ghi ledger. Bắt buộc `idempotencyKey` trong body hoặc header `Idempotency-Key` |

Body khi tạo hoặc sửa. Ngày có thể gửi bằng field chung `date` hoặc field riêng của từng loại:

```jsonc
// count
{ "countDate": "2026-09-25", "reason": "...", "lines": [{ "locationId", "medicineId", "lotId", "actualQty": 8 }] }
// transfers
{ "transferDate": "2026-09-25", "reason": "...", "lines": [{ "sourceLocationId", "destinationLocationId", "medicineId", "lotId", "quantity": 2 }] }
// dispatch
{ "dispatchDate": "2026-09-25", "dispatchType": "HUY" | "TRA_NHA_CUNG_CAP", "supplierName": "...", "reason": "...", "lines": [{ "locationId", "medicineId", "lotId", "quantity": 1 }] }
```

## Kho: ghi trực tiếp 🔒

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/inventory/ledger` | **Legacy, chỉ dùng khi dev.** Ghi một biến động `NHAP`/`XUAT`. **Không kiểm tra session**, và `performedBy` do client gửi |
| GET | `/api/inventory/operations` | Danh sách operation |
| POST | `/api/inventory/operations` | `TRANSFER`, `DISPOSE`, `SUPPLIER_RETURN`, `CORRECTION` (xem [inventory.md](inventory.md#operation-và-correction)) |

## Lâm sàng

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/clinical/patients` | `search`, `page`, `pageSize` |
| POST | `/api/clinical/patients` | Header `Idempotency-Key` (bắt buộc). Body có thể kèm `confirmDuplicate: true`. Trùng thì trả 409 `DUPLICATE_CANDIDATES` kèm `candidates` |
| GET / PATCH | `/api/clinical/patients/:id` | Xem / cập nhật hồ sơ |
| GET | `/api/clinical/visits` | `search`, `page`, `pageSize` (≤ 100) |
| POST | `/api/clinical/visits` | Header `Idempotency-Key` (bắt buộc). Tạo lượt khám `DRAFT` kèm toa rỗng |
| GET / PUT | `/api/clinical/visits/:id` | Xem / sửa lượt khám `DRAFT` (kèm `bodySites`) |
| GET | `/api/clinical/patients/:id/body-sites` | Lịch sử theo vị trí cơ thể của bệnh nhân; `excludeVisitId` (tùy chọn) bỏ một lượt khám |
| GET / POST | `/api/clinical/visits/:id/prescription` | Xem toa / thêm dòng `{ medicineId, quantityBase }` |
| PUT / DELETE | `/api/clinical/visits/:id/prescription/lines/:lineId` | Sửa / xóa dòng |
| POST | `/api/clinical/visits/:id/prescription/preview` | Kiểm tra tồn và đề xuất FEFO cho các dòng cần trừ kho (không ghi) |
| POST | `/api/clinical/visits/:id/reopen` | Mở lại phiếu `CONFIRMED` để chỉnh sửa: hoàn kho bằng bút toán nhập mới, phiếu/toa về `DRAFT`. Header `Idempotency-Key` bắt buộc; body `{ reason }` bắt buộc |
| POST | `/api/clinical/visits/:id/cancel` | Hủy phiếu `CONFIRMED` và hoàn kho bằng bút toán nhập mới. Header `Idempotency-Key` bắt buộc; body `{ reason }` bắt buộc |
| GET | `/api/clinical/visits/:id/stock-deductions` | Các lô/vị trí đã xuất của phiếu (`{ items, restored }`) |
| POST | `/api/clinical/visits/:id/complete` | Hoàn thành phiếu: trừ kho FEFO + chốt `Visit`/toa trong một transaction. Header `Idempotency-Key` bắt buộc; body tùy chọn `{ allocations: [{ lineId, stockId, quantityBase }] }` |
