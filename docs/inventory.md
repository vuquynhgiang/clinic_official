# Tồn kho

Code nằm ở `src/server/inventory/`. Mô hình dữ liệu xem [data-model.md](data-model.md#kho-lô-và-tồn).

## Nguyên lý: ledger và số dư

- `inventory_ledger` là **sổ gốc**: mỗi biến động là một dòng với `qty_delta` có dấu, tính theo đơn vị cơ sở của thuốc.
- `stock_by_location` là **số dư** theo (vị trí, thuốc, lô), dùng để đọc nhanh và chặn tồn âm.
- Hai bảng luôn được ghi **trong cùng một transaction**. Không có đường nào cập nhật số dư mà không ghi ledger.
- Ledger không sửa và không xóa (trigger ở database). Muốn sửa sai, tạo bút toán mới: điều chỉnh, hoặc correction cho operation.

Hàm ghi dùng chung là `postLedgerEntryInTransaction(transaction, command, requestHash, relations)` trong `adapters/prisma-inventory-repository.ts`. Hàm này thực hiện theo thứ tự:

1. Tìm ledger theo `idempotency_key`. Nếu đã có: hash khớp thì replay, lệch thì báo `IDEMPOTENCY_CONFLICT`.
2. Kiểm tra vị trí tồn tại và đang `active`, lô thuộc đúng thuốc và thuốc đang `active`; nếu không, báo `INACTIVE_REFERENCE`.
3. Tạo dòng `stock_by_location` nếu chưa có (`ON CONFLICT DO NOTHING`).
4. Cập nhật số dư với điều kiện `qty_on_hand + delta >= 0`; nếu không thỏa, báo `INSUFFICIENT_STOCK`.
5. Ghi dòng ledger.

Phiếu nhập, phiếu kiểm kê, phiếu chuyển và phiếu xuất đều gọi hàm này, nên guard `active` áp dụng cho cả bốn — kể cả lúc **xác nhận** (không chỉ lúc tạo/sửa nháp), phòng trường hợp vị trí/thuốc bị ngừng sử dụng sau khi phiếu đã lập nháp.

Hai luồng sau **không** gọi `postLedgerEntryInTransaction`, nên guard `active` ở trên không áp dụng cho chúng — cần tự kiểm tra riêng nếu muốn cùng ràng buộc:
- Operation (`adapters/prisma-inventory-operation-repository.ts`) có hàm `applyLedger` riêng, cùng logic cập nhật số dư có điều kiện, và ghi ledger kèm `operation_id` và `is_reversal`. Operation tự gọi `validateReferences` (check `active`) trước khi ghi.
- `POST /api/inventory/adjustments` (`adapters/prisma-inventory-adjustment-repository.ts`) — luồng kiểm kê/điều chỉnh cũ, tự ghi ledger và cập nhật số dư riêng, **không kiểm tra `active`** ở bất kỳ bước nào. UI hiện không còn gọi endpoint này (đã thay bằng phiếu Kiểm kê ở `/inventory/count`), nhưng API vẫn tồn tại và có thể gọi trực tiếp.

## Loại biến động

| `type` | Dấu `qty_delta` | Sinh ra bởi |
|---|---|---|
| `NHAP` | + | Xác nhận phiếu nhập; endpoint legacy `/api/inventory/ledger` |
| `XUAT` | − | Endpoint legacy (xuất kho theo toa chưa triển khai) |
| `DIEU_CHINH` | ± (≠ 0) | Điều chỉnh tồn, xác nhận phiếu kiểm kê |
| `CHUYEN_VI_TRI` | − ở nguồn, + ở đích | Operation `TRANSFER`, xác nhận phiếu chuyển kho |
| `HUY` | − (+ khi đảo) | Operation `DISPOSE`, phiếu xuất loại hủy |
| `TRA_NHA_CUNG_CAP` | − (+ khi đảo) | Operation `SUPPLIER_RETURN`, phiếu xuất loại trả nhà cung cấp |

## Phiếu nhập kho

Luồng: `POST /api/inventory/receipts` tạo phiếu `DRAFT` → `PATCH /receipts/:id` sửa khi còn nháp → `POST /receipts/:id/close` với `action` là `CONFIRM` hoặc `CLOSE`.

- **Tạo:**
  - Header chứa vị trí và ngày nhập; mỗi dòng gồm thuốc, số lô, hạn dùng, số lượng, giá mua, giá bán.
  - Số lô bỏ trống thì mặc định là `ddMMyyyy` của ngày nhập.
  - Hạn dùng không được trước hôm nay (theo ngày phòng khám) và không trước ngày nhập.
  - Mỗi phiếu không lặp (thuốc, số lô, hạn dùng).
  - Vị trí và thuốc phải đang hoạt động.
- **`CONFIRM`:**
  - Mỗi dòng tìm lô theo (thuốc, số lô, hạn dùng); nếu chưa có thì tạo lô mới, với `first_received_date` là ngày nhập.
  - Mỗi dòng ghi một ledger `NHAP` với khóa `receipt:<receiptId>:line:<lineId>`.
  - Gọi lại `CONFIRM` trên phiếu đã xác nhận sẽ trả về ledger cũ, không ghi thêm.
- **`CLOSE`:** đóng phiếu mà **không** ghi tồn (phiếu tạo nhầm).
- Phiếu đã `CONFIRMED` hoặc `CLOSED` thì không sửa được.

## Phiếu kiểm kê, chuyển kho, xuất kho

Ba loại phiếu dùng chung `adapters/prisma-inventory-document-repository.ts` và `src/app/api/inventory/document-route-helpers.ts`.

```text
POST   /api/inventory/{count|transfers|dispatch}              tạo DRAFT (Idempotency-Key)
PATCH  /api/inventory/{...}/:id                               sửa (chỉ DRAFT)
POST   /api/inventory/{...}/:id/cancel                        hủy (chỉ DRAFT)
POST   /api/inventory/{...}/:id/confirm                       xác nhận → ghi ledger (bắt buộc idempotency key)
GET    /api/inventory/{...}?page&pageSize&search&date         danh sách + nextCode preview theo date
```

Dòng chi tiết được chọn từ bảng tồn theo vị trí; mỗi phiếu không lặp dòng tồn. Mọi thuốc và vị trí phải đang hoạt động.

| Phiếu | Dòng | Khi xác nhận |
|---|---|---|
| Kiểm kê (`KK`) | vị trí, thuốc, lô, `actualQty`. Server chốt `expectedQty` = số dư lúc lập/sửa phiếu | Nếu số dư hiện tại ≠ `expectedQty`, báo `STALE_STOCK` (phải sửa phiếu để lấy số mới). Tạo adjustment request `count:<docId>`, ghi `DIEU_CHINH` cho các dòng có chênh lệch ≠ 0 |
| Chuyển kho (`CK`) | nguồn, đích, thuốc, lô, số lượng | Tạo operation `TRANSFER` (`transfer:<docId>`), mỗi dòng ghi 2 ledger `CHUYEN_VI_TRI` (−nguồn, +đích) |
| Xuất kho (`XK`) | vị trí, thuốc, lô, số lượng; loại `HUY` hoặc `TRA_NHA_CUNG_CAP` (loại sau bắt buộc tên nhà cung cấp) | Tạo operation `DISPOSE` hoặc `SUPPLIER_RETURN` (`dispatch:<docId>`), mỗi dòng ghi 1 ledger âm |

Xác nhận là thao tác nguyên tử: một dòng thiếu tồn thì toàn bộ phiếu rollback, trả `INSUFFICIENT_STOCK`. Kết quả (`ledgerIds`, và `items` với phiếu kiểm kê) được lưu vào cột `result`, audit ghi `INVENTORY_<KIND>_CONFIRMED`.

Response trả về tên field theo từng loại (`countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate`). Client phải normalize về contract chung `code/date`; xem `src/app/inventory/document-management.tsx`.

## Cấp mã phiếu

- **Định dạng:** `<prefix><ddMMyy>-<NNN>`, với prefix `NK` (nhập), `KK` (kiểm kê), `CK` (chuyển), `XK` (xuất). Ngày là **ngày nghiệp vụ** của phiếu, và phiếu không gửi ngày thì lấy ngày phòng khám hôm nay.
- **Cấp mã:** `allocateDocumentCode()` (`adapters/document-code-sequence.ts`) chạy **trong transaction tạo phiếu**:
  ```sql
  INSERT INTO inventory_document_code_sequences (prefix, last_number) VALUES ($prefix, 1)
  ON CONFLICT (prefix) DO UPDATE SET last_number = inventory_document_code_sequences.last_number + 1
  RETURNING last_number
  ```
  Transaction rollback thì số cũng được trả lại, nên mã không nhảy số khi tạo phiếu thất bại. Transaction tạo phiếu chạy Read Committed, để các request đồng thời xếp hàng chờ khóa dòng sequence.
- **Preview:** `previewDocumentCode()` trả `last_number + 1` để hiển thị trong popup. Đây chỉ là mã dự kiến; mã thật do server cấp khi lưu, client không được coi mã preview là chính thức.
- Mã không đổi khi sửa ngày của phiếu nháp.

## Điều chỉnh tồn (API trực tiếp)

`POST /api/inventory/adjustments` hỗ trợ hai `action`:

- `PREVIEW`: trả số dư hiện tại và chênh lệch cho từng dòng (vị trí, thuốc, lô, `actualQty`).
- `CONFIRM`: bắt buộc `expectedQtyOnHand` cho từng dòng, lấy từ lúc preview. Nếu số dư đã khác, báo `STALE_STOCK`. Ngược lại ghi `DIEU_CHINH` cho các dòng có chênh lệch.

Cần `idempotencyKey` và `reason`. Endpoint bị chặn ở production.

## Operation và correction

`POST /api/inventory/operations` với `action`:

| `action` | Payload chính | Ledger |
|---|---|---|
| `TRANSFER` | `source`, `destination` (cùng thuốc, cùng lô, khác vị trí), `quantity` | 2 dòng `CHUYEN_VI_TRI` |
| `DISPOSE` | `source`, `quantity` | 1 dòng `HUY` âm |
| `SUPPLIER_RETURN` | `source`, `quantity` | 1 dòng `TRA_NHA_CUNG_CAP` âm |
| `CORRECTION` | `operationId` gốc, `replacement` (một trong ba action trên) | Đảo toàn bộ ledger của operation gốc (`is_reversal = true`), rồi ghi ledger của replacement |

- Mỗi operation chỉ được correction **một lần** (`corrects_operation_id` unique), và không correction một correction.
- Operation sinh ra từ phiếu chuyển kho hoặc phiếu xuất kho cũng là operation, nên cũng có thể correction qua endpoint này.
- `GET /api/inventory/operations` trả danh sách operation kèm số ledger và tên người thực hiện.

## Xem tồn và thẻ kho

- `GET /api/inventory/stock`:
  - `view=location` (mặc định): số dư theo từng (vị trí, thuốc, lô).
  - `view=product`: cộng dồn theo thuốc.
  - Lọc theo `medicineId`, `lotId`, `locationId`, `search`; phân trang.
- `GET /api/inventory/stock/card`: lịch sử ledger (thẻ kho) của một thuốc. Muốn xem riêng một dòng tồn thì truyền **đồng thời** `lotId` và `locationId`.

## FEFO

`POST /api/clinical/visits/:id/prescription/preview` gọi `previewPrescription()` (`application/fefo-preview-service.ts`). Hàm này **chỉ đề xuất**, chưa ghi ledger; xuất kho theo toa phải xác nhận thủ công trước khi được bật tự động.

- Chỉ chạy cho toa `DRAFT` của lượt khám `DRAFT`, có ít nhất một dòng, và mọi thuốc đang hoạt động.
- Thứ tự ưu tiên lô: hạn dùng sớm nhất → ngày nhập đầu sớm nhất → số lô → mã vị trí → id.
- Loại khỏi danh sách phân bổ, kèm lý do: thuốc ngừng (`INACTIVE_MEDICINE`), vị trí ngừng (`INACTIVE_LOCATION`), hết tồn (`ZERO_STOCK`), thiếu hạn dùng (`MISSING_EXPIRY`), và lô có hạn ≤ hôm nay (`EXPIRED`, theo ngày phòng khám).
- Kết quả của từng dòng gồm số yêu cầu, số phân bổ được, số thiếu (`shortageBase`), danh sách phân bổ theo lô/vị trí và danh sách bị loại.

## Cảnh báo

`GET /api/inventory/alerts` trả về hai loại cảnh báo:

- **Hạn dùng:** các lô còn tồn, phân mức `EXPIRED` (quá hạn), `TODAY`, `WITHIN_30`, `WITHIN_60`, `WITHIN_90`. Số ngày còn lại tính theo ngày phòng khám.
- **Tồn thấp:** tổng tồn của thuốc (mọi vị trí) nhỏ hơn `reorder_threshold`, áp dụng cho thuốc có ngưỡng > 0.

`POST /api/inventory/alerts` với `{ lotId, severity }` đánh dấu một cảnh báo hạn dùng là đã xem, riêng cho từng bác sĩ. Khi lô chuyển sang mức mới thì cảnh báo hiện lại. Chuông thông báo trên shell gọi endpoint này.

## Báo cáo tồn

`GET /api/inventory/reports/stock`:

- **Lọc:** `medicineId`, `lotId`, `location`, `status` (`ALL`, `ACTIVE`, `INACTIVE`, `LOW_STOCK`, `EXPIRING`, `EXPIRED`, `ZERO_STOCK`), `from`/`to` (`YYYY-MM-DD`, quy đổi thành khoảng thời gian UTC của ngày phòng khám), và phân trang.
- **Xuất CSV:** thêm `format=csv`.
