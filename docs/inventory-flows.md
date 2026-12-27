# Luồng quản lý kho (theo màn hình)

Tài liệu này mô tả các luồng quản lý kho hiện tại **theo góc nhìn người dùng** (menu → thao tác → điều gì xảy ra ở backend). Muốn hiểu cơ chế ledger/idempotency/cấp mã ở tầng code, xem [inventory.md](inventory.md) — tài liệu đó là nguồn tham chiếu kỹ thuật chi tiết hơn, tài liệu này chỉ tóm tắt lại phần cần thiết và tập trung vào "luồng nào ứng với màn hình nào".

Code nằm ở `src/server/inventory/` (backend) và `src/app/inventory/` + `src/app/reports/` (UI). Mô hình dữ liệu: [data-model.md](data-model.md#kho-lô-và-tồn).

## Nguyên lý chung (nhắc lại ngắn gọn)

- Mọi biến động tồn kho ghi một dòng vào `inventory_ledger` (append-only, không sửa/xóa) và cập nhật `stock_by_location` **trong cùng một transaction**, qua hàm lõi `postLedgerEntryInTransaction`.
- Hàm lõi này chặn ghi nếu vị trí hoặc thuốc không còn `active`, và chặn tồn âm bằng compare-and-swap ở DB.
- Ngoại lệ duy nhất: bước **reverse** khi Correction (xem mục Operation & Correction) cố ý bỏ qua check `active`, vì sửa sai lịch sử không nên bị chặn bởi trạng thái hiện tại của vị trí/thuốc.
- Sửa sai không update/delete ledger cũ — luôn tạo bút toán mới (điều chỉnh, hoặc correction đảo ngược).

## Bản đồ menu → route → code

Menu "Kho" (`src/app/components/clinic-shell.tsx`) có 5 mục (Danh mục thuốc đã chuyển sang Cấu hình hệ thống, Danh mục chung, tab Thuốc và dụng cụ y tế tại `/settings/medicines`; `/inventory/medicines` redirect sang đó). `/inventory` tự redirect sang `/inventory/stock`, không phải trang landing riêng. Báo cáo tồn kho (`/reports`) nằm ở menu riêng, không thuộc nhóm "Kho".

| Menu | Route | `page.tsx` | Component chính |
|---|---|---|---|
| Thuốc và dụng cụ y tế (trước là Danh mục thuốc) | `/settings/medicines` (cũ `/inventory/medicines` redirect) | `settings/medicines/page.tsx` | `MedicineCatalog` |
| Tồn kho | `/inventory/stock` | `inventory/stock/page.tsx` | `StockManagement` |
| Nhập kho | `/inventory/receipts` | `inventory/receipts/page.tsx` | `ReceiptManagement` |
| Kiểm kê | `/inventory/count` | `inventory/count/page.tsx` | `InventoryDocumentManagement` (`kind="COUNT"`) |
| Chuyển kho | `/inventory/operations` | `inventory/operations/page.tsx` | `InventoryDocumentManagement` (`kind="TRANSFER"`) |
| Xuất kho | `/inventory/dispatch` | `inventory/dispatch/page.tsx` | `InventoryDocumentManagement` (`kind="DISPATCH"`) |
| Báo cáo tồn | `/reports` | `reports/page.tsx` | `StockReportManagement` |

**Lưu ý dễ nhầm:** route `/inventory/operations` (menu "Chuyển kho") render **phiếu chuyển kho** (`InventoryDocumentManagement kind="TRANSFER"`), **không phải** màn hình cho API `POST /api/inventory/operations` (Operation & Correction ở mục dưới). Tên route trùng với tên API nhưng là hai khái niệm khác nhau — dễ gây nhầm lẫn khi đọc code lần đầu.

Ba màn Kiểm kê/Chuyển kho/Xuất kho dùng chung một component `InventoryDocumentManagement` (`src/app/inventory/document-management.tsx`), chỉ khác `kind` truyền vào và cách map field response (`countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate` → chuẩn hóa về `code`/`date` chung qua `normalizeItem`).

## 1. Vị trí kho & lô thuốc

Cấu trúc kho dựng ở **Cấu hình hệ thống → Kho** (`/settings/warehouses`, quyền `org.manage`): chi nhánh → kho → khu vực (loại khu theo GPP) → dãy → kệ → tầng → vị trí, kèm nhật ký nhiệt độ, độ ẩm. Xem mục "Chọn vị trí theo cây kho" ở cuối và [nghiep-vu/luong-4-kho.md](nghiep-vu/luong-4-kho.md).

- **Vị trí cũ:** phòng khám dùng trước khi có cây kho có **4 vị trí cố định** `Kho chính`, kệ `A`, tầng 1–4 (mã `KHO-01-KE-A-T01`…`T04`), không thuộc khu nào.
- **Khởi tạo tự động:** khi vào trang **Nhập kho** mà hệ thống chưa có vị trí nào, `receipts/page.tsx` tự gọi `initializeLocations()` để tạo 4 vị trí trên (upsert, an toàn khi gọi lại nhiều lần).
- **Tắt vị trí:** `PATCH /api/inventory/locations` chỉ nhận `{ id, active: false }` — không cho bật lại qua route này. Bị chặn nếu vị trí còn tồn (`qty_on_hand` tổng > 0) → `CONFLICT`. Đây là hành động "khai tử", không phải cờ hiển thị.
- **Tạo lô:** `POST /api/inventory/lots` — bắt buộc thuốc đang `active`; `expiredDate` phải ≥ `firstReceivedDate` (mặc định là hôm nay nếu không truyền). Trùng `(medicineId, lotNumber, expiredDate)` (kể cả khi hết hạn để trống — dùng `NULLS NOT DISTINCT`) → `409 DUPLICATE_LOT`.
- Không có màn hình UI riêng cho "tạo lô" độc lập — lô thường được tạo tự động khi xác nhận phiếu nhập (nếu chưa tồn tại lô khớp thuốc/số lô/hạn dùng).

## 2. Nhập kho (`/inventory/receipts`)

```
POST /api/inventory/receipts            tạo phiếu DRAFT
PATCH /api/inventory/receipts/:id       sửa (chỉ khi còn DRAFT)
POST /api/inventory/receipts/:id/close  { action: "CONFIRM" | "CLOSE" }
POST /api/inventory/receipts/:id/void   { reason }  hủy phiếu đã xác nhận (D59)
GET  /api/inventory/receipts?page&pageSize&search&date
```

- Popup nhập liệu: ngày nhập, nhà cung cấp; chọn thuốc qua popup bảng (checkbox, tìm kiếm), rồi nhập số lô (mặc định `ddMMyyyy` theo ngày nhập nếu để trống), hạn dùng (phải sau hôm nay, D61), số lượng, giá mua cho từng dòng và chia số lượng vào vị trí (mục "Phiếu nhập: một dòng chia nhiều vị trí").
- Mã phiếu (`NK<ddMMyy>-<NNN>`) do server cấp, hiển thị read-only, client chỉ thấy bản preview.
- **`CONFIRM`:** với mỗi dòng, tìm lô đã có (thuốc + số lô + hạn dùng) hoặc tạo mới, rồi ghi một ledger `NHAP`. Idempotent theo dòng (`receipt:<receiptId>:line:<lineId>`) nên gọi lại `CONFIRM` trên phiếu đã xác nhận chỉ trả lại kết quả cũ, không ghi thêm.
- **`CLOSE`:** đóng phiếu **không** ghi tồn — dùng khi tạo nhầm phiếu.
- Phiếu đã `CONFIRMED`/`CLOSED` thì khóa, không sửa được nữa.
- Danh sách hỗ trợ phân trang + tìm kiếm phía server (mã phiếu, ghi chú, vị trí, tên thuốc).

## 3. Kiểm kê (`/inventory/count`)

Dùng chung API `POST/PATCH /api/inventory/count`, `.../confirm`, `.../cancel` (xem pattern chung ở trên).

- Detail chọn qua popup bảng tồn theo vị trí (chọn nhiều dòng), rồi nhập **số thực tế** (`actualQty`) cho từng dòng. Server tự chốt `expectedQty` = số dư tại thời điểm lập/sửa phiếu.
- **Xác nhận:** nếu số dư hiện tại đã khác `expectedQty` (ai đó đổi tồn sau khi lập phiếu) → `409 STALE_STOCK`, phải sửa lại phiếu để lấy số mới rồi xác nhận lại.
- Nếu khớp: tạo một `adjustment request` (`count:<docId>`), ghi `DIEU_CHINH` cho từng dòng có chênh lệch ≠ 0 (dòng chênh lệch = 0 bị bỏ qua, không ghi ledger rác).
- Guard `active` áp dụng cả lúc xác nhận (không chỉ lúc lập nháp) — nếu vị trí/thuốc bị ngừng dùng sau khi lập phiếu, xác nhận sẽ bị chặn `409 CONFLICT`.

## 4. Chuyển kho (`/inventory/operations`, phiếu — không nhầm với Operation API)

Cùng pattern document ở trên, `kind="TRANSFER"`.

- Detail: chọn dòng tồn nguồn qua popup, chọn vị trí đích (áp dụng chung cho cả phiếu), nhập số lượng từng dòng.
- **Xác nhận:** tạo operation `TRANSFER` (`transfer:<docId>`), mỗi dòng ghi **2 ledger** `CHUYEN_VI_TRI` (− ở nguồn, + ở đích) cùng `operationId`.
- Một dòng thiếu tồn ở nguồn → toàn phiếu rollback, `409 INSUFFICIENT_STOCK`.

## 5. Xuất kho (`/inventory/dispatch`)

Cùng pattern document, `kind="DISPATCH"`.

- Popup có thêm lựa chọn loại xuất: `HUY` (hủy thuốc) hoặc `TRA_NHA_CUNG_CAP` (trả nhà cung cấp — bắt buộc chọn nhà cung cấp từ danh mục; gõ tên mới thì thêm vào danh mục khi lưu, D60). API nhận `supplierId` hoặc `supplierName` (tên được ghép vào danh mục, trùng tên không phân biệt hoa thường thì dùng lại); danh sách trả `supplier { id, name }`.
- **Xác nhận:** tạo operation `DISPOSE` hoặc `SUPPLIER_RETURN` (`dispatch:<docId>`), mỗi dòng ghi 1 ledger âm.
- Phiếu xuất kho chỉ dùng cho hủy và trả nhà cung cấp. Xuất theo toa do phiếu bán thuốc ở quầy dược làm (mục "Quầy dược" ở cuối).

## 6. Operation & Correction (chỉ có API, chưa có UI)

`POST /api/inventory/operations`:

| `action` | Payload chính | Ledger |
|---|---|---|
| `TRANSFER` | `source`, `destination`, `quantity` | 2 dòng `CHUYEN_VI_TRI` |
| `DISPOSE` | `source`, `quantity` | 1 dòng `HUY` âm |
| `SUPPLIER_RETURN` | `source`, `quantity` | 1 dòng `TRA_NHA_CUNG_CAP` âm |
| `CORRECTION` | `operationId` gốc + `replacement` (1 trong 3 action trên) | Đảo toàn bộ ledger gốc (`is_reversal=true`) rồi ghi ledger mới |

Đây chính là API mà việc **xác nhận phiếu Chuyển kho/Xuất kho** gọi ngầm bên trong (mỗi lần xác nhận phiếu tạo ra một operation). Nó cũng dùng được độc lập (không qua phiếu), và là cách **duy nhất** để sửa sai một operation cũ (`CORRECTION`).

**Hiện trạng UI:** không có màn gọi API này trực tiếp (component `OperationManagement` không dùng đã bỏ). Sửa sai trên giao diện là nút **Hủy phiếu đã xác nhận** ở phiếu Chuyển kho/Xuất kho (ADR D59 của EcosystemClinic): `POST /api/inventory/{transfers|dispatch}/:id/void` với `{ reason }`, tạo operation `CORRECTION` **không có replacement** (`idempotency_key = void:<id>`) để đảo toàn bộ ledger của phiếu, rồi chuyển phiếu sang `CANCELLED` kèm `void_reason`. Thiếu tồn để đảo thì trả 409. Phiếu nhập hủy qua `POST /api/inventory/receipts/:id/void` bằng dòng `DIEU_CHINH` âm (DB không cho `NHAP` âm). Phiếu kiểm kê không hủy sau xác nhận.

- Mỗi operation chỉ correction được **một lần** (`corrects_operation_id` unique ở DB), và không correction một correction.
- Phần **reverse** của correction cố ý không check `active` — sửa sai lịch sử không nên bị chặn vì vị trí/thuốc đã ngừng dùng sau đó. Phần **replacement** (nghiệp vụ mới) thì vẫn check `active` bình thường.

## 7. Xem tồn & thẻ kho (`/inventory/stock`)

Hai tab:

- **Tồn theo sản phẩm** (`view=product`): cộng dồn tồn theo thuốc, không phân theo lô/vị trí.
- **Tồn theo vị trí** (`view=location`, mặc định): từng dòng (vị trí, thuốc, lô) riêng biệt.

Mỗi dòng có nút mở rộng xem **thẻ kho** = lịch sử ledger:

- Nếu mở từ dòng **sản phẩm**: xem toàn bộ lịch sử của thuốc đó, mọi lô/vị trí.
- Nếu mở từ dòng **vị trí cụ thể**: chỉ lịch sử đúng (thuốc, lô, vị trí) đó — API `GET /api/inventory/stock/card` yêu cầu truyền **đồng thời** `lotId` và `locationId` để lọc kiểu này (thiếu một trong hai sẽ bị từ chối).

Hỗ trợ deep-link mở sẵn thẻ kho qua query string (`?openCard=1&medicineId=...&lotId=...&locationId=...`) — dùng bởi nút "Mở tồn"/"Xem thẻ kho" từ Báo cáo.

## 8. Cảnh báo (chuông thông báo + mẫu báo cáo hệ thống)

Không còn trang riêng. Chuông thông báo trên shell hiển thị cảnh báo và có nút "Đã xem"; danh sách đầy đủ xem ở `/reports?template=stock-expiring` (Hạn dùng) và `/reports?template=stock-low` (Tồn thấp, dataset `medicine_stock`).

`GET /api/inventory/alerts` trả 2 nhóm:

- **Hạn dùng:** lô còn tồn > 0, phân mức `EXPIRED` (quá hạn) / `TODAY` / `WITHIN_30` / `WITHIN_60` / `WITHIN_90` (theo ngày phòng khám). Lô còn hạn > 90 ngày không cảnh báo.
- **Tồn thấp:** tổng tồn của thuốc (mọi vị trí) nhỏ hơn `reorder_threshold` — chỉ áp dụng cho thuốc có đặt ngưỡng > 0.

`POST /api/inventory/alerts` `{ lotId, severity }` đánh dấu một cảnh báo hạn dùng là **đã xem, riêng cho từng bác sĩ** (không phải toàn hệ thống). Khi lô chuyển sang mức nghiêm trọng hơn (VD từ `WITHIN_30` sang `TODAY`), cảnh báo cũ đã ack không còn khớp severity hiện tại nên hiện lại như mới — server sẽ từ chối ack một severity không còn đúng với hiện trạng lô. Chỉ cảnh báo hạn dùng ack được; tồn thấp không có nút ack. Chuông thông báo trên shell cũng gọi endpoint này để đếm badge.

## 9. Báo cáo tồn (`/reports`)

`GET /api/inventory/reports/stock`:

- **Lọc:** thuốc, lô, vị trí (nhận cả mã quét `LOC:<id>` hoặc UUID thuần), trạng thái (`ALL/ACTIVE/INACTIVE/LOW_STOCK/EXPIRING/EXPIRED/ZERO_STOCK` — suy diễn theo thứ tự ưu tiên, không phải cột lưu sẵn), khoảng ngày cập nhật.
- **Xuất CSV:** thêm `?format=csv` — file có BOM để Excel đọc đúng tiếng Việt, và escape ký tự đầu ô (`= + - @`) để chống công thức Excel độc hại (CSV injection) khi mở file.
- Mỗi dòng có nút "Mở tồn" dẫn sang thẻ kho tương ứng (dùng deep-link ở mục 7).

## 10. FEFO preview (trong toa thuốc lâm sàng)

`POST /api/clinical/visits/:id/prescription/preview` — **chỉ đề xuất phân bổ lô theo FEFO, không ghi ledger, không trừ tồn**. Hoàn thành phiếu khám **không** trừ kho; trừ kho thật do phiếu bán thuốc ở quầy dược làm (cùng `allocateFefo()`), dòng toa "mua ngoài" bị bỏ qua. Ngoài các lý do dưới, FEFO còn bỏ qua dòng tồn ở khu không được bán (biệt trữ, trả về, thu hồi).

- Chỉ chạy được cho toa `DRAFT` của lượt khám `DRAFT`, có ít nhất 1 dòng, mọi thuốc trong toa đang `active`.
- Thứ tự ưu tiên chọn lô: hạn dùng sớm nhất → ngày nhập đầu sớm nhất (FIFO phụ) → số lô → mã vị trí → id (tie-break ổn định).
- Loại khỏi đề xuất kèm lý do: `INACTIVE_MEDICINE`, `INACTIVE_LOCATION`, `ZERO_STOCK`, `MISSING_EXPIRY` (lô không có hạn dùng), `EXPIRED` (hạn ≤ hôm nay theo ngày phòng khám).
- Kết quả: số lượng yêu cầu, số phân bổ được, số thiếu (`shortageBase`), chi tiết phân bổ theo lô/vị trí cho từng dòng thuốc.

## Ghi chú thêm

- **`/api/inventory/ledger`** (ghi một dòng ledger đơn lẻ, `NHAP`/`XUAT`) là endpoint legacy chỉ dùng dev, tự chặn ở production, không kiểm tra session. Không có UI nào gọi endpoint này.
- **`/api/inventory/adjustments`** (điều chỉnh tồn trực tiếp, độc lập với phiếu Kiểm kê) đã bị **retire hoàn toàn** — route/service/repository/domain và component UI orphan liên quan đã xóa khỏi codebase (2026-09-28). Điều chỉnh tồn hiện chỉ thực hiện qua phiếu Kiểm kê.
- Danh mục thuốc (`/settings/medicines`, `src/server/medicine/`) là dữ liệu nền cho mọi luồng trên (tên, đơn vị cơ sở, giá, ngưỡng tồn, `active`) nhưng bản thân không có ledger/số lượng — không tính là "luồng quản lý kho" theo nghĩa biến động tồn.

## Quầy dược (xuất kho theo toa)

Màn `/pharmacy` (quyền `pharmacy.dispense`): tab "Chờ xuất thuốc" liệt kê phiếu khám đã hoàn thành còn thuốc chưa bán; bấm "Bán thuốc" để nhập số lượng mua từng dòng, xem trước lô FEFO và thu tiền cùng lúc. Tab "Phiếu đã bán" xem chi tiết và hủy phiếu (hoàn kho, bắt buộc lý do, quyền `pharmacy.void`). Chi tiết ở `docs/clinical.md`, mục "Quầy dược".

## Chọn vị trí theo cây kho

Mọi ô chọn vị trí ở màn kho (phiếu nhập, nhập từ ảnh OCR, chuyển kho, tồn kho, xử lý kho) lấy từ `loadLocationOptions` (`src/server/inventory/adapters/location-options.ts`) và hiển thị bằng `locationLabel`/`locationSelectOptions` (`src/shared/location-option.ts`): nhóm theo "Chi nhánh › Kho", nhãn "mã vị trí · loại khu vực". Vị trí cũ chưa gắn cây thì giữ nhãn "Tầng N · mã". Quy tắc GPP (khu biệt trữ/trả về/thu hồi không xuất bán, khu nhiệt độ chỉ nhận thuốc đúng điều kiện bảo quản) chặn ở `postLedgerEntryInTransaction` và các route phiếu kho trả `400 VALIDATION_ERROR` kèm lý do; xuất Hủy/Trả nhà cung cấp từ khu biệt trữ vẫn được phép.

## Phiếu nhập: một dòng chia nhiều vị trí

- Vị trí không còn ở đầu phiếu. Mỗi dòng phiếu (`inventory_receipt_lines`) có các phân bổ (`inventory_receipt_line_allocations`: vị trí + số lượng, duy nhất theo cặp dòng-vị trí). Phiếu cũ được migration chuyển thành mỗi dòng một phân bổ tại vị trí đầu phiếu cũ (ledger, tồn không đổi).
- Nháp được lưu khi chưa chia đủ (tổng phân bổ ≤ số lượng dòng). Xác nhận bắt buộc tổng = số lượng của mọi dòng, mỗi phân bổ là một bút toán `NHAP` tại vị trí đó (khóa idempotency `receipt:<id>:line:<allocationId>`), cùng một transaction nên một dòng lỗi thì không ghi dòng nào. Quy tắc GPP ở `postLedgerEntryInTransaction` áp cho từng phân bổ.
- API `POST/PATCH /api/inventory/receipts`: `lines[].allocations = [{ locationId, quantity }]`. `locationId` ở đầu body vẫn nhận như tiện lợi (OCR, trợ lý AI): dòng nào không nêu `allocations` thì xếp toàn bộ vào vị trí đó. Phản hồi trả `lines[].allocations[]` kèm `location`.
- Giao diện (Nhập kho → Thêm/Sửa phiếu): view "Theo thuốc" (mở rộng từng dòng để chia vị trí) và "Theo vị trí" (gom theo vị trí, thêm/bỏ thuốc và số lượng) cùng sửa một dữ liệu; "vị trí mặc định" điền sẵn cho thuốc mới thêm.

Danh sách phiếu nhập: `GET /api/inventory/receipts?sort=receiptCode|receiptDate|status|createdAt|updatedAt&dir=asc|desc` (trường lạ về mặc định createdAt giảm dần). Mỗi phiếu kèm `trace { createdBy, createdAt, updatedBy, updatedAt }` suy ra từ audit (`INVENTORY_RECEIPT_CREATED/UPDATED/CONFIRMED/CLOSED`), không lưu cột riêng. Giao diện: sắp xếp, kéo mép đổi độ rộng và ẩn/hiện cột (lưu theo trình duyệt).

## Nhà cung cấp của phiếu nhập

- Danh mục `suppliers` (tên, mã số thuế, điện thoại, địa chỉ; tên duy nhất không phân biệt hoa thường). `inventory_receipts.supplier_id` không bắt buộc: **một phiếu tối đa một nhà cung cấp**, đổi được khi phiếu còn Nháp.
- `GET /api/inventory/suppliers?search=` (`stock.view`); `POST /api/inventory/suppliers` (`stock.receive`) tạo nhanh, trùng tên thì trả bản đã có kèm `existing: true` (200). `POST/PATCH /api/inventory/receipts` nhận `supplierId`; phản hồi và danh sách trả `supplier { id, name }`; tìm kiếm theo tên nhà cung cấp.
- Giao diện: ô "Nhà cung cấp" trong Thông tin phiếu, mục "+ Thêm mới" ở cuối danh sách chọn mở popup tạo nhanh và chọn luôn cho phiếu; cột "Nhà cung cấp" trong danh sách phiếu (ẩn/hiện được).
- Không nhầm với "cơ sở cung ứng" của đơn thuốc quốc gia: đó là nơi bán cho bệnh nhân (cơ sở của mình), không phải nhà cung cấp mình mua hàng về.
