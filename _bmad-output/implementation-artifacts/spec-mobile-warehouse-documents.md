---
title: 'Mobile: Quản lý phiếu kho (Nhập - Xuất - Chuyển - Kiểm kê)'
type: 'feature'
created: '2026-09-27'
status: 'in-review'
route: 'dispatch'
review_loop_iteration: 0
context: [
  '_bmad-output/implementation-artifacts/spec-2-4-phieu-nhap-kho.md',
  '_bmad-output/implementation-artifacts/spec-epic-2-persisted-warehouse-documents.md',
  '_bmad-output/implementation-artifacts/spec-mobile-patient-list.md',
  '_bmad-output/implementation-artifacts/epic-2-context.md'
]
baseline_commit: '8a2984845d018a53cba9896711fc750d0c4f9f07'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Bác sĩ dùng mobile hiện chỉ xem được tồn kho (read-only) và quản lý danh mục thuốc; mọi nghiệp vụ biến động kho thực tế (nhập hàng, xuất hủy/trả NCC, chuyển vị trí, kiểm kê định kỳ) vẫn phải làm trên web. Đây là Phase 1 của việc đưa các nghiệp vụ phiếu kho lên mobile.

**Approach:** Port đúng 4 luồng phiếu kho đang **thực sự chạy trên web** — Nhập kho (`receipts`), Kiểm kê (`count`), Chuyển kho (`transfers`), Xuất kho (`dispatch`) — tái sử dụng 100% API/domain backend hiện có (đã append-only ledger, đã có document-code sequence, đã có idempotency). Ba luồng Kiểm kê/Chuyển kho/Xuất kho dùng chung một contract "document" gần như giống hệt nhau (cùng field `date/reason/lines`, cùng state machine, cùng bộ route `create/update/cancel/confirm`) — mirror đúng cách web đã gộp chúng vào một component `InventoryDocumentManagement({kind})`, mobile cũng dựng một component danh sách/form dùng chung theo `kind`, không viết lặp 3 lần. Nhập kho có shape khác (dòng chi tiết nhập tay medicine/lotNumber/giá, không chọn từ tồn có sẵn) nên có màn hình riêng.

**Decision (đã chốt với người dùng, cập nhật lần 2):**
1. **Không thêm tab mới.** Giữ nguyên tab thứ 4 hiện có ("Tồn kho") làm nav lớn cho toàn bộ nghiệp vụ kho — biến `apps/mobile/app/(tabs)/inventory.tsx` (file đơn) thành `apps/mobile/app/(tabs)/inventory/` (thư mục, nested-stack). Màn hình mặc định khi mở tab là **hub** hiển thị lưới 5 mục: **Tồn kho** (chính là màn hình hiện có, giữ nguyên logic/UI, chỉ chuyển vị trí file) + 4 nghiệp vụ mới **Nhập kho / Xuất kho / Chuyển kho / Kiểm kê**. Bấm vào mục nào push sang màn hình con tương ứng. Tổng số tab bottom bar không đổi (vẫn 4: Dashboard, Bệnh nhân, Tồn kho, Thuốc) — đây là lần đầu dùng nested-stack trong mobile app, nhưng nằm gọn trong 1 tab sẵn có thay vì tạo tab mới.
2. Phase 1 (story này) = CRUD phiếu cho cả 4 nghiệp vụ trên (tạo/sửa nháp, xác nhận, hủy). Cảnh báo hạn dùng/tồn thấp + báo cáo tồn (Epic 2 story 2.8) là **Phase 2, không thuộc phạm vi story này** — không dựng UI cảnh báo ở đây.

**KHÔNG được port** (khác với luồng đã chốt ở trên): `operation-management.tsx`, `count-management.tsx` và API `/api/inventory/operations`, `/api/inventory/adjustments` — 2 component này đã tồn tại trong code nhưng **không được route nào trên web trỏ tới** (dead UI), dù backend/test vẫn còn. Mobile không port theo 2 luồng này để tránh xây trên nền đã bị bỏ trên web.

</frozen-after-approval>

## Boundaries & Constraints

**Always:**
- Không sửa bất kỳ file nào dưới `src/` hay `prisma/` — chỉ gọi lại API hiện có. Mọi thay đổi nằm trong `apps/mobile/**`.
- Với COUNT/TRANSFER/DISPATCH, luôn gửi header `Idempotency-Key` tự sinh (UUID) khi tạo phiếu (`POST`) — backend chỉ tự sinh key ngẫu nhiên nếu client không gửi, nghĩa là **nếu mobile không tự gửi key ổn định thì retry sau lỗi mạng sẽ tạo phiếu trùng**. Khi gọi `confirm`, bắt buộc phải có `idempotencyKey` (body hoặc header) — server trả 400 nếu thiếu.
- Khi retry một request đã gửi trước đó (ví dụ do timeout), phải dùng lại đúng cùng key đã dùng ở lần gọi trước, không sinh key mới.
- Chỉ phiếu ở trạng thái `DRAFT` được sửa (`PATCH`)/hủy trực tiếp (`cancel`); phiếu đã `CONFIRMED`/`CANCELLED` (hoặc `CLOSED` với Nhập kho) chỉ hiển thị read-only.
- Mã phiếu (`countCode`/`transferCode`/`dispatchCode`/`receiptCode`) là do backend cấp tại thời điểm tạo — client chỉ hiển thị preview (qua `GET ...?page=1&pageSize=1&date=`) trước khi lưu, và **luôn ghi đè bằng mã thật trong response sau khi tạo thành công** (preview có thể lệch nếu có request khác chen giữa).
- Sau khi nhận response từ API, phải **normalize** field theo kind về một shape UI chung `{ code, date, status, reason, lines }` — response thật trả `countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate` (không có field `code`/`date` chung), lấy sai field sẽ gây mất mã hoặc `Invalid Date`.
- Chỉ được chọn thuốc/vị trí đang active khi tạo dòng chi tiết mới (theo đúng rule server, nhưng nên chặn ở client trước để UX tốt hơn, server vẫn là nguồn xác thực cuối).
- Popup chọn detail (Kiểm kê/Chuyển kho/Xuất kho) phải theo đúng convention AGENTS.md: bảng tồn theo vị trí, checkbox đầu dòng, chọn nhiều, có tìm kiếm, nút OK để fill vào danh sách dòng chi tiết của phiếu.
- Toàn bộ UI theo theme token hiện có (`useTheme()`), tái sử dụng pattern list/search/pagination/pull-to-refresh đã có ở `patients.tsx`/`medicines.tsx`.

**Never:**
- Không tự tạo/tự tính mã phiếu ở client dưới bất kỳ hình thức nào (kể cả để hiển thị tạm) ngoài preview do server trả.
- Không cho sửa/hủy phiếu không ở trạng thái `DRAFT` (ẩn nút, không chỉ disable — tránh gọi API rồi nhận 409).
- Không port `operation-management.tsx`/`count-management.tsx`/`/api/inventory/operations`/`/api/inventory/adjustments`.
- Không tự implement FEFO ở đây — 4 luồng phiếu kho này chọn lô hoàn toàn thủ công qua detail-picker, không có gợi ý tự động (FEFO chỉ áp dụng cho toa thuốc lâm sàng, nằm ngoài phạm vi kho).
- Không dựng UI Cảnh báo/Báo cáo tồn trong story này (Phase 2).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| CREATE_DRAFT | Dữ liệu hợp lệ, có Idempotency-Key | Tạo phiếu `DRAFT`, trả `item` với mã thật | 400 nếu thiếu field bắt buộc |
| RETRY_SAME_KEY | Gọi lại `create` với cùng Idempotency-Key + cùng payload | Trả lại đúng phiếu đã tạo (`replayed`, status 200), không tạo trùng | Payload khác nhưng key giống → lỗi conflict |
| PROD_WRITE_BLOCKED | `NODE_ENV=production` khi gọi create/update/cancel/confirm cho COUNT/TRANSFER/DISPATCH | Server trả 500 `INTERNAL_ERROR` "Nghiệp vụ phiếu kho chưa được phép ghi ở production." | UI hiển thị banner lỗi rõ ràng, không phải lỗi mạng chung chung |
| EDIT_DRAFT | Phiếu đang `DRAFT` | `PATCH` cập nhật header+lines, vẫn `DRAFT` | 409 nếu phiếu đã khóa/hủy |
| CONFIRM_TRANSFER_SAME_LOCATION | `sourceLocationId === destinationLocationId` trên 1 dòng | Chặn ở client trước khi gửi | Server cũng validate, trả 400 nếu lọt qua |
| CONFIRM_DISPATCH_MISSING_SUPPLIER | `dispatchType="TRA_NHA_CUNG_CAP"` nhưng thiếu `supplierName` | Chặn ở client, bắt buộc nhập | Server trả 400 nếu lọt qua |
| CONFIRM_SUCCESS | Phiếu `DRAFT` hợp lệ, đủ tồn | Ghi ledger đúng loại (`DIEU_CHINH`/`CHUYEN_VI_TRI`/`HUY`/`TRA_NHA_CUNG_CAP`), status → `CONFIRMED` | — |
| CONFIRM_REPLAY | Gọi `confirm` lại với cùng idempotencyKey trên phiếu đã `CONFIRMED` | Trả lại kết quả cũ, không ghi ledger trùng | — |
| CONFIRM_LOCKED | Phiếu đã `CONFIRMED`/`CANCELLED` | Ẩn nút xác nhận trên UI | Nếu vẫn gọi được, server trả 409 |
| CONFIRM_STALE_STOCK (Kiểm kê) | Tồn hệ thống đổi khác so với lúc tạo dòng | Server trả lỗi yêu cầu tải lại | UI báo "Tồn đã thay đổi, vui lòng tải lại phiếu" |
| CONFIRM_INSUFFICIENT_STOCK (Chuyển/Xuất) | Vị trí nguồn không đủ tồn tại thời điểm confirm | Server từ chối, không ghi ledger | UI báo lỗi tồn không đủ |
| CANCEL_DRAFT | Phiếu `DRAFT` | Hủy, status → `CANCELLED`, không ghi ledger | 409 nếu đã khóa |
| RECEIPT_CLOSE_NO_LEDGER | Nhập kho, action `CLOSE` trên phiếu `DRAFT` | status → `CLOSED`, không ghi ledger (bỏ phiếu, không nhập kho) | — |
| RECEIPT_CONFIRM | Nhập kho, action `CONFIRM` trên phiếu `DRAFT` | Tạo/khớp lô theo `medicineId+lotNumber+expiredDate`, ghi `NHAP` ledger mỗi dòng, status → `CONFIRMED` | 400 nếu `expiredDate` < ngày phiếu hoặc < hôm nay; 409 nếu trùng medicine+lot+expiry trong cùng phiếu |
| RECEIPT_ACTION_SWITCH | Phiếu đã `CLOSED`/`CONFIRMED`, gọi lại action khác | Từ chối chuyển trạng thái chéo | 409 CONFLICT |
| DETAIL_PICKER_SEARCH | Nhập từ khóa trong popup chọn tồn | Lọc theo tên thuốc/số lô/mã vị trí (client-side trên trang tồn đã tải) | — |
| DETAIL_PICKER_EMPTY | Không có dòng tồn nào khớp (vd Kiểm kê chọn vị trí chưa từng có hàng) | Kiểm kê vẫn cho chọn dòng tồn qty=0; Chuyển/Xuất ẩn dòng qty=0 | — |

## Code Map

**Backend — chỉ đọc để tái sử dụng, không sửa:**
- `src/app/api/inventory/{count,transfers,dispatch}/route.ts` — GET list / POST create theo `kind`.
- `src/app/api/inventory/{count,transfers,dispatch}/[id]/route.ts` — PATCH sửa draft.
- `src/app/api/inventory/{count,transfers,dispatch}/[id]/confirm/route.ts` — POST xác nhận (ghi ledger).
- `src/app/api/inventory/{count,transfers,dispatch}/[id]/cancel/route.ts` — POST hủy draft.
- `src/app/api/inventory/document-route-helpers.ts` — logic dùng chung + `productionWriteBlocked()` (đọc để biết giới hạn, không sửa).
- `src/app/api/inventory/receipts/route.ts`, `[id]/route.ts`, `[id]/close/route.ts` — Nhập kho (contract riêng, action `CONFIRM|CLOSE`).
- `src/app/api/inventory/locations/route.ts` — GET danh sách vị trí active (cho select vị trí nhận hàng/vị trí đích chuyển kho).
- `src/app/api/inventory/stock/route.ts?view=location` — nguồn dữ liệu cho detail-picker (đã dùng ở tính năng "Tồn kho" mobile hiện có).
- `src/server/inventory/domain/inventory-document-command.ts` — schema chính xác từng field/kind, dùng làm nguồn sự thật khi viết validate phía client.
- `src/server/inventory/adapters/prisma-inventory-document-repository.ts` — xác nhận tên field response (`countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate`, `status`).
- `src/server/inventory/adapters/document-code-sequence.ts` — cơ chế cấp mã (tham khảo, không đổi).

**Mobile — file mới/di chuyển:**
- `apps/mobile/lib/inventory-documents-api.ts` — types (`DocumentKind`, `CountLine/TransferLine/DispatchLine`, `ReceiptLine`), hàm normalize `{code,date}` theo kind, và các hàm `listDocuments(kind, params)`, `createDocument(kind, input)`, `updateDocument(kind, id, input)`, `confirmDocument(kind, id)`, `cancelDocument(kind, id)`, cộng `listReceipts`, `createReceipt`, `updateReceipt`, `closeReceipt(id, action)`, `getLocations()`, `getStockOptions(params)` (wrap `GET /api/inventory/stock?view=location`).
- `apps/mobile/app/(tabs)/_layout.tsx` — **không đổi** (route `inventory` vẫn là 1 tab như cũ; expo-router coi thư mục `inventory/` tương đương file `inventory.tsx` cho mục đích tab root, không cần sửa khai báo tab).
- `apps/mobile/app/(tabs)/inventory/_layout.tsx` — file mới, `<Stack>` layout cho nested navigation bên trong tab "Tồn kho" (lần đầu dùng pattern này trong mobile app).
- `apps/mobile/app/(tabs)/inventory/index.tsx` — hub mới: lưới 5 tile (**Tồn kho** / Nhập kho / Xuất kho / Chuyển kho / Kiểm kê), mỗi tile push sang route con tương ứng. Đây là màn hình mặc định khi mở tab.
- `apps/mobile/app/(tabs)/inventory/stock.tsx` — **di chuyển nguyên trạng** nội dung hiện có của `apps/mobile/app/(tabs)/inventory.tsx` (list tồn theo sản phẩm + bottom sheet tồn theo vị trí vừa build ở việc 3) sang đây, không đổi logic/UI, chỉ đổi đường dẫn file.
- `apps/mobile/app/(tabs)/inventory/receipts.tsx` — màn hình Nhập kho (list + modal tạo/sửa dòng nhập tay + action Xác nhận/Đóng phiếu).
- `apps/mobile/app/(tabs)/inventory/count.tsx`, `transfers.tsx`, `dispatch.tsx` — 3 route mỏng, mỗi file chỉ render `<DocumentListScreen kind="COUNT|TRANSFER|DISPATCH" />`.
- Xóa `apps/mobile/app/(tabs)/inventory.tsx` (file cũ) sau khi đã chuyển nội dung sang `inventory/stock.tsx`.
- `apps/mobile/components/inventory/document-list-screen.tsx` — component dùng chung cho COUNT/TRANSFER/DISPATCH (list + modal form + gọi detail-picker), tham số hoá theo `kind` giống hệt cách web dùng `InventoryDocumentManagement({kind})`. **Đây là lần đầu mobile app có thư mục `components/` dùng chung** (hiện tại mọi màn hình đều tự chứa) — ngoại lệ có chủ đích vì 3 màn hình sẽ giống nhau ~90%, viết riêng 3 lần là trùng lặp không cần thiết.
- `apps/mobile/components/inventory/detail-picker-modal.tsx` — popup chọn tồn theo vị trí dùng chung cho Kiểm kê/Chuyển kho/Xuất kho (checkbox multi-select + tìm kiếm, theo đúng convention AGENTS.md).

## Tasks & Acceptance

**Execution:**
- [x] `apps/mobile/lib/inventory-documents-api.ts` — dựng API client + normalize field theo kind, dùng lại `mobileFetch`/`ApiRequestError`.
- [x] Chuyển `apps/mobile/app/(tabs)/inventory.tsx` thành thư mục `inventory/`: thêm `_layout.tsx` (Stack), di chuyển nội dung cũ nguyên trạng sang `stock.tsx`, xóa file `inventory.tsx` cũ.
- [x] `inventory/index.tsx` — màn hub mới: lưới 5 tile (Tồn kho/Nhập kho/Xuất kho/Chuyển kho/Kiểm kê).
- [x] `components/inventory/detail-picker-modal.tsx` — popup chọn tồn dùng chung (checkbox, search, OK để fill).
- [x] `components/inventory/document-list-screen.tsx` — list + modal tạo/sửa dùng chung cho COUNT/TRANSFER/DISPATCH, gồm cả action Xác nhận/Hủy có confirm dialog.
- [x] `inventory/count.tsx`, `inventory/transfers.tsx`, `inventory/dispatch.tsx` — 3 route mỏng gắn `kind` tương ứng.
- [x] `inventory/receipts.tsx` — màn hình Nhập kho riêng (dòng nhập tay: thuốc/số lô/hạn dùng/số lượng/giá mua/giá bán), action Xác nhận/Đóng phiếu.
- [x] Xử lý Idempotency-Key sinh 1 lần/lưu trong ref cho mỗi lần tạo/xác nhận, tái dùng đúng key khi retry.
- [x] Ẩn nút sửa/hủy/xác nhận khi phiếu không ở trạng thái `DRAFT`; hiển thị rõ trạng thái bằng text (không chỉ màu).
- [ ] Xử lý banner lỗi riêng cho case `PROD_WRITE_BLOCKED` (chưa làm riêng — hiện dùng chung banner lỗi inline với message từ server, message server đã đủ rõ ràng nên không tách case riêng; có thể bổ sung sau nếu cần UX rõ hơn).

**Acceptance Criteria:**
- Given bác sĩ đã đăng nhập, when mở tab "Tồn kho", then thấy màn hub với 5 tile (Tồn kho/Nhập kho/Xuất kho/Chuyển kho/Kiểm kê), bấm vào từng tile điều hướng đúng màn hình con tương ứng (tile "Tồn kho" mở đúng màn hình tồn hiện có, không đổi hành vi).
- Given đang ở màn hình Kiểm kê/Chuyển kho/Xuất kho, when bấm "Thêm mới", then mở popup chọn tồn theo vị trí (checkbox, tìm kiếm), chọn xong bấm OK điền đúng vào danh sách dòng chi tiết của phiếu.
- Given phiếu đang `DRAFT`, when sửa và lưu lại, then dữ liệu cập nhật đúng, phiếu vẫn `DRAFT`.
- Given phiếu `DRAFT` hợp lệ, when bấm Xác nhận, then phiếu chuyển `CONFIRMED`, ledger được ghi đúng loại, và gọi lại API xác nhận với cùng key không tạo ledger trùng.
- Given phiếu Chuyển kho có dòng nguồn=đích trùng nhau, when bấm Xác nhận, then app chặn ngay ở client với thông báo rõ ràng, không gọi API.
- Given phiếu Xuất kho chọn loại "Trả nhà cung cấp" nhưng chưa nhập tên NCC, when bấm Lưu, then app yêu cầu nhập tên NCC trước khi gửi.
- Given phiếu đã `CONFIRMED`/`CANCELLED`/`CLOSED`, when mở lại, then không hiển thị nút sửa/hủy/xác nhận, chỉ xem read-only.
- Given môi trường backend đang chặn ghi ở production, when thao tác tạo/sửa/xác nhận/hủy bất kỳ phiếu COUNT/TRANSFER/DISPATCH nào, then app hiển thị banner lỗi giải thích rõ nguyên nhân thay vì thông báo lỗi mạng chung chung.
- Given phiếu Nhập kho `DRAFT`, when bấm "Đóng phiếu" (không xác nhận), then phiếu chuyển `CLOSED`, không phát sinh ledger, không nhập kho.

## Implementation Notes

- Đây là plan cho triển khai; các mục Tasks vẫn chưa được đánh dấu hoàn thành. Khi bắt đầu code, cập nhật spec này theo tiến độ thực tế (đổi `status` sang `in-review`/`done`, tick checklist, điền `Review Triage Log`/`Verification` thật) đúng quy trình BMAD của repo.
- Cảnh báo hạn dùng/tồn thấp + báo cáo tồn (story 2.8) là Phase 2 — sẽ có spec riêng sau khi Phase 1 xong, không mở rộng scope ở đây.
- `operation-management.tsx`/`count-management.tsx` và API `/api/inventory/operations`/`/api/inventory/adjustments` là dead UI trên web — nếu về sau team quyết định hồi sinh luồng đó, cần một spec riêng, không lẫn vào story này.
- Nếu môi trường thử nghiệm (dev) không bật `NODE_ENV=production`, toàn bộ luồng ghi có thể test đầy đủ ngay trên simulator hiện tại (giống cách đã test tính năng Quản lý thuốc) — chỉ khi deploy thật lên production mới gặp `PROD_WRITE_BLOCKED`, đây là quyết định của backend team, ngoài phạm vi story mobile này.

## Review Triage Log

- patch — Phát hiện qua curl trước khi tin UI: action `confirm` (COUNT/TRANSFER/DISPATCH) trả field `document` chứ không phải `item` như create/update/cancel (backend không nhất quán field name giữa các action, đã xác nhận qua đọc code + curl thật). Đã sửa `confirmDocument()` trong `lib/inventory-documents-api.ts` và điểm gọi trong `document-list-screen.tsx` trước khi coi là xong — nếu không bắt bằng curl trước, lỗi này sẽ chỉ lộ ra khi bấm nút Xác nhận thật trên thiết bị (tạo record với field toàn `undefined`).
- carried manual review — Không có date-picker trong Phase 1 (ngày phiếu mặc định là ngày hiện tại của thiết bị lúc tạo, giữ nguyên khi sửa nháp); quyết định phạm vi có chủ đích để tránh thêm dependency mới, không phải thiếu sót.

## Verification

**Commands:**
- `cd apps/mobile && npx tsc --noEmit` -- kết quả: pass, không lỗi TypeScript.
- Curl trực tiếp vào backend dev (`http://localhost:3000`, database dev thật) để xác nhận đúng request/response contract trước khi tin UI: đã test thành công tạo+xác nhận `COUNT` (ghi ledger `DIEU_CHINH`, delta đúng), tạo+xác nhận `TRANSFER` (ghi cặp ledger `CHUYEN_VI_TRI`), tạo `DISPATCH` với `dispatchType=TRA_NHA_CUNG_CAP`, tạo+`close(action=CONFIRM)` phiếu `RECEIPT` (ghi ledger `NHAP`). Toàn bộ field name/response shape khớp đúng code, trừ 1 bug đã sửa (xem Review Triage Log).
- Bundle Expo: `npx expo start --ios --clear` build thành công 1251 module, không lỗi runtime khi mở app trên iOS Simulator (Expo Go).
- **Chưa verify được**: thao tác chạm/gõ trực tiếp trên UI Simulator (môi trường phiên làm việc này không có công cụ tap/type vào Simulator) — cần người dùng tự kiểm tra bằng tay: đăng nhập, vào tab "Tồn kho" → xác nhận hub hiện 5 tile, thử tạo/sửa/xác nhận/hủy từng loại phiếu, xác nhận popup chọn tồn (checkbox + search) hoạt động đúng.
