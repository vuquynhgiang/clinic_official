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

Phiếu nhập, phiếu kiểm kê, phiếu chuyển, phiếu xuất và **nghiệp vụ thay thế/mới của operation** (`TRANSFER`/`DISPOSE`/`SUPPLIER_RETURN`, kể cả phần replacement của `CORRECTION`) đều gọi hàm này, nên guard `active` áp dụng cho tất cả — kể cả lúc **xác nhận** (không chỉ lúc tạo/sửa nháp), phòng trường hợp vị trí/thuốc bị ngừng sử dụng sau khi phiếu đã lập nháp.

**Ngoại lệ có chủ đích:** phần **reverse** của `CORRECTION` (đảo ngược ledger của operation gốc khi sửa sai) **không** đi qua `postLedgerEntryInTransaction`, nên không bị guard `active` — dùng hàm riêng `applyReversalLedger` trong `adapters/prisma-inventory-operation-repository.ts` (cùng logic cập nhật số dư có điều kiện, nhưng bỏ qua check active). Lý do: sửa sai một giao dịch lịch sử không nên bị chặn chỉ vì vị trí/thuốc đó đã ngừng dùng sau này — nếu không sẽ không thể correction những operation cũ tại các vị trí đã "khai tử".

**Hoàn kho** (hủy phiếu bán thuốc, mở lại/hủy phiếu khám theo quy trình cũ) **đi qua** `postLedgerEntryInTransaction` với tùy chọn `{ restock: true }`: chỉ nhận `NHAP` dương, bỏ qua kiểm tra vị trí/thuốc đang hoạt động và quy tắc khu vực (sửa sai lịch sử không bị chặn bởi trạng thái hiện tại), còn idempotency, cập nhật tồn không âm và ghi sổ cùng giao dịch dùng chung đường với ghi thường. Chỉ bước reverse của `CORRECTION` còn tự ghi (số lượng có thể âm, đánh dấu `isReversal`).

## Loại biến động

| `type` | Dấu `qty_delta` | Sinh ra bởi |
|---|---|---|
| `NHAP` | + | Xác nhận phiếu nhập; endpoint legacy `/api/inventory/ledger` |
| `XUAT` | − | Phiếu bán thuốc ở quầy dược (mục cuối); endpoint legacy `/api/inventory/ledger` |
| `DIEU_CHINH` | ± (≠ 0) | Điều chỉnh tồn, xác nhận phiếu kiểm kê |
| `CHUYEN_VI_TRI` | − ở nguồn, + ở đích | Operation `TRANSFER`, xác nhận phiếu chuyển kho |
| `HUY` | − (+ khi đảo) | Operation `DISPOSE`, phiếu xuất loại hủy |
| `TRA_NHA_CUNG_CAP` | − (+ khi đảo) | Operation `SUPPLIER_RETURN`, phiếu xuất loại trả nhà cung cấp |

## Phiếu nhập kho

Luồng: `POST /api/inventory/receipts` tạo phiếu `DRAFT` → `PATCH /receipts/:id` sửa khi còn nháp → `POST /receipts/:id/close` với `action` là `CONFIRM` hoặc `CLOSE`. Phiếu đã xác nhận hủy được bằng `POST /receipts/:id/void` với `{ reason }` (`stock.receive`, D59): trừ lại tồn bằng dòng `DIEU_CHINH` âm, chuyển sang `CANCELLED`; thiếu tồn để trừ thì 409.

- **Tạo:**
  - Header chứa ngày nhập, nhà cung cấp, ghi chú; mỗi dòng gồm thuốc, số lô, hạn dùng, số lượng, giá mua và các phân bổ vị trí (mục "Phiếu nhập: một dòng chia nhiều vị trí" trong [inventory-flows.md](inventory-flows.md)).
  - Số lô bỏ trống thì mặc định là `ddMMyyyy` của ngày nhập.
  - Hạn dùng phải **sau hôm nay** (theo ngày phòng khám) và không trước ngày nhập, cho khớp với FEFO (coi lô hạn đến hôm nay là hết hạn). Xác nhận phiếu kiểm tra lại điều này (ADR D61 của EcosystemClinic).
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
POST   /api/inventory/{transfers|dispatch}/:id/void           hủy phiếu đã xác nhận, body { reason } (D59)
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

Logic phân bổ lô dùng chung giữa xem trước và hoàn thành phiếu, tách thành hàm thuần `allocateFefo()` (`application/fefo-preview-service.ts`) không IO, nhận danh sách dòng toa + danh sách tồn ứng viên + ngày phòng khám, trả về kết quả phân bổ — để preview và dispense luôn tính giống hệt nhau.

- `POST /api/clinical/visits/:id/prescription/preview` gọi `previewPrescription()`: đọc tồn ngoài transaction, **chỉ đề xuất, không ghi ledger**. Dùng để xem trước trước khi quyết định.
- **Cũ, chỉ còn cho dữ liệu theo quy trình cũ:** `POST /api/clinical/visits/:id/complete` từng gọi `completeVisit()` (`application/dispense-prescription-service.ts`, repository `PrismaDispensePrescriptionRepository.completeVisit`): **hoàn thành phiếu khám và thực sự trừ tồn** (đường duy nhất; bỏ qua dòng `externalPurchase`; chuyển `Visit` sang `CONFIRMED` cùng transaction). Chạy trong một transaction Serializable duy nhất — khóa dòng `prescriptions`/`clinical_visits` bằng `SELECT ... FOR UPDATE`, đọc tồn kho mới nhất, chạy lại `allocateFefo()` (không tái dùng kết quả preview phía client vì tồn có thể đã đổi giữa lúc xem trước và lúc xác nhận), từ chối nếu không đủ tồn (`INSUFFICIENT_STOCK`), rồi gọi `postLedgerEntryInTransaction()` ghi một dòng `XUAT` cho mỗi lô được phân bổ và chuyển `Prescription.status` sang `CONFIRMED`. Idempotency key của request lưu ở bảng `prescription_dispense_requests` kèm kết quả phân bổ (cột `result`); gọi lại cùng key trả về nguyên kết quả cũ, không trừ tồn lần hai. Sau khi `CONFIRMED`, toa bị khóa — không còn sửa/xóa dòng được (muốn sửa sai cần cơ chế điều chỉnh riêng, chưa triển khai).
- Chỉ chạy cho toa `DRAFT` của lượt khám `DRAFT`, có ít nhất một dòng, và mọi thuốc đang hoạt động. Hoàn thành phiếu dùng cùng điều kiện này cho các dòng cần trừ — nếu prescription không còn `DRAFT` (ví dụ đã dispense trước đó bằng key khác) thì bị từ chối ngay ở bước validate, trước khi chạy allocation.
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

## Đơn vị cơ sở của thuốc

- `Medicine.unitBase` mở rộng từ Hộp/Cái thành 13 đơn vị (Hộp, Cái, Viên, Gói, Chai, Lọ, Ống, Tuýp, Vỉ, Ống tiêm, Túi, Miếng, Thang), định nghĩa một chỗ ở `src/shared/medicine-units.ts` (mã Prisma ↔ nhãn). Thêm đơn vị mới = thêm giá trị enum (migration `ALTER TYPE ... ADD VALUE`) và một dòng trong file này.
- Đơn vị cơ sở chỉ là đơn vị mua/bán của thuốc. Tồn kho, giá bán và dòng toa đếm theo đơn vị nhỏ nhất (giao diện hiển thị "Cái"); hệ số quy đổi chỉ dùng tính giá (giá mua theo đơn vị cơ sở ÷ quy đổi). "Cái" bắt buộc quy đổi bằng 1.

## Xuất kho theo toa: quầy dược

Hoàn thành phiếu khám **không còn trừ kho**. Xuất kho theo toa do **phiếu bán thuốc** tại quầy dược thực hiện (`PrismaPharmacyRepository.createSale`, `src/server/pharmacy/`): phân bổ FEFO bằng `allocateFefo()` cho số lượng bệnh nhân mua, ghi `XUAT` qua `postLedgerEntryInTransaction` và lưu kết quả phân bổ ở `pharmacy_sale_lines.allocations` cùng transaction Serializable. Hủy phiếu bán hoàn kho bằng `NHAP` mới đúng lô/vị trí. Các mô tả "hoàn thành phiếu trừ kho" ở trên chỉ còn đúng cho dữ liệu theo quy trình cũ (hoàn kho khi mở lại/hủy phiếu cũ).
