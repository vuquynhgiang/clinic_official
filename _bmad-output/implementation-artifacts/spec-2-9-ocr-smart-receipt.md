# Spec 2.9: OCR Smart Receipt (Nhập kho tự động qua hình ảnh hóa đơn)

## 1. Context & Objective
Hiện tại, nhân viên phòng khám phải nhập liệu thủ công toàn bộ thông tin (Tên thuốc, HSD, Số Lô, Số lượng, Đơn giá) khi tạo Phiếu Nhập Kho (`Receipt`). Việc này mất thời gian và dễ sai sót đối với các hóa đơn dài từ nhà cung cấp (ví dụ: Buymed).

**Mục tiêu (Objective):**
Xây dựng tính năng "Smart Receipt" sử dụng AI OCR (Gemini 1.5) để tự động trích xuất dữ liệu từ ảnh chụp hóa đơn, kết hợp thuật toán Fuzzy Matching để đối chiếu tên thuốc với Database, và cung cấp một giao diện Split-View (kéo thả chia màn hình) để người dùng đối chiếu và chỉnh sửa trước khi chốt phiếu.

## 2. Acceptance Criteria (Tiêu chí nghiệm thu)

1. **Upload & OCR Processing**: 
   - Có nút "Tạo phiếu từ ảnh (OCR)" tại danh sách phiếu nhập.
   - Upload ảnh thành công, có trạng thái loading.
   - AI trả về đúng JSON Schema (Tên, Số Lô, HSD format YYYY-MM-DD, Số lượng, Đơn giá).
2. **Split-View UI**:
   - Màn hình chia làm 2 nửa: Trái (Ảnh chụp), Phải (Form dữ liệu).
   - Có thể kéo (drag handle) để thay đổi độ rộng 2 bên.
   - Bên trái hỗ trợ zoom/pan ảnh.
3. **Fuzzy Matching & Error Handling**:
   - Hệ thống tự động so khớp `rawProductName` từ AI với `Product` trong DB (sử dụng Fuzzy Search / Trigram).
   - Dòng nào match thành công: Điền sẵn `productId`.
   - Dòng nào trượt (Unmatched): Bôi đỏ/vàng cảnh báo, khóa nút "Tạo Phiếu". Người dùng phải chọn thủ công hoặc tạo mới thuốc qua Dropdown.
4. **Data Integrity**:
   - Chỉ được phép ghi vào `inventory_ledger` thông qua hàm chuẩn `postLedgerEntryInTransaction` khi người dùng bấm Submit.
   - Giao diện OCR chỉ đóng vai trò "Draft đề xuất", không ghi đè hay thay đổi bất kỳ record nào trong database trước khi ấn Submit.

## 3. Technical Design

- **LLM Engine**: Dùng `AI SDK` (Vercel) + `google-generative-ai` model `gemini-1.5-flash` để trích xuất JSON.
- **Frontend Dependencies**:
  - `react-resizable-panels`: Cho layout chia đôi màn hình.
  - `react-zoom-pan-pinch`: Cho trình xem ảnh hóa đơn.
- **API**: Tạo `POST /api/inventory/receipts/ocr-parse`
- **Fuzzy Match**: Tận dụng `pg_trgm` (Postgres similarity) hoặc thư viện JS (fuse.js) tùy độ phức tạp để map tên thuốc.
- **Date Handling**: Đảm bảo HSD (ví dụ `230428` trên hóa đơn) được AI parse ra đúng `2028-04-23` và Backend xử lý theo `clinic-date.ts` của dự án (lưu `@db.Date`).

## 4. Step-by-Step Implementation Plan

Dành cho Agent (Amelia/Developer) để triển khai code:

### Bước 1: Setup Backend OCR API & Prompt
1. Cấu hình thư viện và tạo endpoint `app/api/inventory/receipts/ocr-parse/route.ts`.
2. Định nghĩa cấu trúc JSON Schema bằng `zod` cho Output (Items: name, batch, expiry, qty, price).
3. Viết System Prompt hướng dẫn Gemini trích xuất dữ liệu, chú ý ép định dạng ngày tháng `YYYY-MM-DD`.

### Bước 2: Fuzzy Matching Logic
1. Trong cùng API OCR (hoặc một hàm service gọi sau khi có kết quả OCR), lấy mảng `items`.
2. Với mỗi item, query DB `Product` table để tìm thuốc có tên tương đồng nhất (ưu tiên dùng `similarity` của Postgres).
3. Trộn (Merge) kết quả `productId` (hoặc `null` nếu trượt) vào payload trả về cho Frontend.

### Bước 3: Split-View UI Layout
1. Cài đặt 2 thư viện `react-resizable-panels` và `react-zoom-pan-pinch`.
2. Tạo component `OcrReceiptWorkspace.tsx`.
3. Dựng layout với thẻ `<ResizablePanelGroup direction="horizontal">`. 
4. Panel trái: Component `<TransformWrapper>` bọc thẻ `<img>`.
5. Panel phải: Tái sử dụng component Form của Phiếu nhập nháp, nhưng ép dạng lưới (Grid/Table compact).

### Bước 4: Tích hợp Luồng & Error Handling
1. Gắn state của Form với kết quả từ API OCR.
2. Hiển thị UI màu đỏ (error state) cho các cell chưa có `productId`.
3. Cho phép Inline Search (Click vào tên thuốc -> mở Popover chọn thuốc khác).
4. Xử lý nút "Submit": Lấy data từ Form, map sang DTO chuẩn của tính năng Phiếu Nhập hiện tại, gọi action tạo DRAFT hoặc gọi `postLedgerEntryInTransaction` tùy ngữ cảnh.

---
*(End of Spec)*
