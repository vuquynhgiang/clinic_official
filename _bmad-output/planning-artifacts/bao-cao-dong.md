---
title: 'Báo cáo động tùy chỉnh (trình dựng báo cáo)'
type: 'planning'
created: '2026-11-09'
status: 'draft'
---

# Báo cáo động tùy chỉnh

## 1. Mục tiêu

Người dùng có quyền tự dựng báo cáo theo 5 bước: **chọn trường dữ liệu → lọc → nhóm theo → tổng hợp → biểu đồ**, chạy, xuất CSV và lưu để dùng lại. Mẫu tham chiếu là trình "Custom Report" của ManageEngine (video `baocao.mov`). Giai đoạn này chỉ làm dữ liệu **kho**.

## 2. Quyết định đã chốt

| # | Câu hỏi | Quyết định |
|---|---|---|
| 1 | Ai được tạo/lưu báo cáo? | **Theo phân quyền** (xem mục 3). |
| 2 | Dataset đầu tiên | **Kho** (tồn theo vị trí, sổ kho, phiếu nhập/xuất/chuyển/kiểm kê). Lâm sàng để sau. |
| 3 | Gửi mail, lịch chạy tự động | **R5**, ngoài phạm vi spec này. |

Giả định (chờ xác nhận): chỉ làm báo cáo dạng bảng (Tabular); Matrix và xuất Excel/PDF để sau; báo cáo là **chỉ đọc**, không bao giờ ghi ledger hay `stock_by_location`.

## 3. Phân quyền

Dự án chưa có RBAC (đang để sau). Spec này **không tự dựng RBAC**, chỉ định nghĩa quyền cần có và một điểm kiểm tra duy nhất:

| Quyền | Ý nghĩa |
|---|---|
| `report.view` | Xem và chạy báo cáo đã lưu, xuất CSV |
| `report.create` | Tạo, sửa, xóa báo cáo của chính mình |
| `report.manage` | Sửa/xóa báo cáo của người khác, chia sẻ cho cả phòng khám |
| `dataset.inventory` | Được chọn dataset kho khi dựng báo cáo (mỗi dataset có quyền dataset riêng, để lâm sàng gắn `dataset.clinical` sau này) |

- Mọi route báo cáo gọi `requirePermission(doctor, key)` ở **một chỗ** (`src/server/reports/application/permissions.ts`).
- Khi chưa có RBAC, `requirePermission` cho phép mọi tài khoản đăng nhập hiện có (tất cả đều là chủ phòng khám); khi RBAC ra đời chỉ cần đổi hàm này.
- Quyền dataset phải kiểm tra **ở backend khi chạy báo cáo**, không chỉ ẩn trên giao diện, vì báo cáo đã lưu có thể do người khác chia sẻ.
- Cờ gói và hạn mức từ Ecosystem (R4) chồng lên trên: hết hạn gói thì vẫn xem và xuất, chặn tạo/sửa (guard ghi ở `src/proxy.ts` đã có).

## 4. Định nghĩa báo cáo (JSON)

```json
{
  "dataset": "stock_by_location",
  "columns": ["medicineName", "lotNumber", "locationCode", "qtyOnHand"],
  "dateFilter": { "field": "updatedAt", "preset": "last_30_days" },
  "filters": { "match": "all", "rules": [{ "field": "status", "op": "in", "value": ["EXPIRING", "LOW_STOCK"] }] },
  "groupBy": ["locationCode"],
  "orderBy": [{ "field": "locationCode", "dir": "asc" }],
  "summaries": [{ "field": "qtyOnHand", "fn": "sum" }],
  "chart": { "type": "bar", "axis": "locationCode", "value": "qtyOnHand_sum" }
}
```

- Toàn bộ được kiểm tra bằng Zod **theo danh mục dataset**: trường nào cũng phải có trong danh mục, toán tử phải hợp kiểu trường, hàm tổng hợp chỉ cho trường số.
- `match`: một công tắc "khớp tất cả / khớp bất kỳ" cho cả báo cáo (video cho chọn AND/OR từng dòng nên thứ tự ưu tiên mơ hồ; không làm vậy).
- Toán tử: chữ `is, is_not, contains, not_contains, starts_with, ends_with, in`; số `eq, neq, gt, gte, lt, lte, between`; ngày dùng `dateFilter` (preset hoặc from–to, theo ngày phòng khám qua `clinic-date`).
- Mốc ngày mở rộng từ nhóm "Cập nhật" hiện có: hôm nay, hôm qua, tuần này/trước, tháng này/trước, quý, năm, 7/15/30 ngày qua, khoảng tùy chọn.
- Biểu đồ giai đoạn đầu: `pie`, `bar`, `line`.

## 5. Danh mục dataset (nằm trong code, có phiên bản)

Mỗi trường khai báo: `key`, nhãn tiếng Việt, kiểu (`text|number|date|enum`), `filterable`, `sortable`, `groupable`, `aggregatable`, nguồn (cột DB hoặc biểu thức tính sẵn), và danh sách giá trị khi là enum hoặc tra cứu.

**R1 – `stock_by_location`** (thay logic báo cáo tồn hiện tại): `medicineName, unitBase, lotNumber, expiryDate, daysUntilExpiry, locationCode, locationLevel, qtyOnHand, status, updatedAt`. Trường tính sẵn `status` (ACTIVE / LOW_STOCK / EXPIRING / EXPIRED / ZERO_STOCK / INACTIVE) và `daysUntilExpiry` phải có định nghĩa dùng chung với báo cáo hiện tại để kết quả không đổi.

**R2 – thêm:**
- `inventory_ledger`: thời điểm, loại bút toán, thuốc, lô, vị trí, `qtyDelta`, lý do, có phải đảo ngược không.
- `inventory_documents`: phiếu nhập/kiểm kê/chuyển/xuất gộp, trường `kind`, mã, ngày, trạng thái, số dòng, lý do.

Tương thích loại hình (`CLINIC`/`PHARMACY`) và cờ gói là thuộc tính của dataset, kiểm tra qua entitlement; giai đoạn này cả hai loại hình đều thấy dataset kho.

## 6. Engine chạy báo cáo

- Biên dịch định nghĩa thành truy vấn **tham số hóa** trên bảng/cột trong danh mục (Prisma hoặc `$queryRaw` có tham số); không bao giờ ghép chuỗi từ giá trị người dùng, không có SQL tự do.
- Nhóm và tổng hợp chạy bằng SQL. Báo cáo tồn hiện lọc và sắp xếp trong bộ nhớ → R1 phải chuyển sang SQL (trạng thái LOW_STOCK dựa tổng tồn theo thuốc nên dùng CTE/subquery).
- Giới hạn: tối đa **30.000 dòng** cho xem/xuất, timeout truy vấn, phân trang bắt buộc khi xem (20/100 dòng). Vượt giới hạn trả lỗi rõ ràng yêu cầu thu hẹp bộ lọc.
- Mặc định đọc trong transaction chỉ đọc; không ghi gì.
- Xuất CSV dùng lại `csvCell` (chống chèn công thức) và ghi điều kiện lọc ở đầu file, kể cả báo cáo động.
- Thay "Show Query" của video bằng **dòng mô tả dễ đọc** do engine sinh ra (ví dụ "Lọc: Trạng thái là Sắp hết hạn; nhóm theo Vị trí"). Không lộ SQL.

## 7. Lưu trữ (R3)

Bảng `report_definitions` trong DB của tenant (không cần `tenant_id`, kiến trúc DB riêng từng tenant):

`id`, `name`, `datasetKey`, `datasetVersion`, `definition jsonb`, `ownerId`, `shared boolean`, `folderId?`, `createdAt`, `updatedAt`.

- Tạo/sửa dùng idempotency key như các thao tác ghi khác; mọi thay đổi ghi audit.
- Báo cáo đã lưu tham chiếu trường theo `key` + `datasetVersion`; khi bỏ hoặc đổi một trường, trường đó ghi "ngừng dùng" trong danh mục để báo cáo cũ báo lỗi dễ hiểu thay vì hỏng im lặng.
- Thư mục báo cáo (`report_folders`) làm ở R3 nếu bản đầu thấy cần; không bắt buộc.

## 8. Giao diện

Menu "Báo cáo" đổi thành danh sách báo cáo (có sẵn mẫu "Tồn hiện tại và thẻ kho"), nút "Tạo báo cáo" (kiểu viên thuốc như Calendar). Trình dựng là một trang có 5 mục thu gọn/mở rộng (không viền, tiêu đề + ghi chú ngắn như `PageHeading`):

1. **Chọn trường**: `Transfer` hai cột, sắp thứ tự được.
2. **Lọc**: bộ lọc ngày + danh sách điều kiện (cột, toán tử, giá trị; giá trị chọn từ popup danh sách thật của trường), công tắc "khớp tất cả / bất kỳ".
3. **Nhóm theo**: cột nhóm, thứ tự sắp xếp.
4. **Tổng hợp**: Count / Sum / Average / Max / Min cho trường số; ẩn mục này nếu dataset không có trường số được chọn.
5. **Biểu đồ**: loại, cột trục, giá trị.

Nút "Chạy báo cáo" hiển thị kết quả bảng (dùng `ClinicTable` có sort, kéo thả cột, độ rộng) cùng biểu đồ; nút "Lưu báo cáo", "Xuất CSV". Màu đi qua token trong `globals.css`, hỗ trợ giao diện tối.

## 9. Stories

### R1 – Engine và dataset tồn kho
- Danh mục dataset + Zod định nghĩa; engine biên dịch và chạy; chuyển báo cáo tồn hiện tại sang dùng engine bằng một định nghĩa dựng sẵn.
- `requirePermission` và danh sách quyền ở mục 3.
- API: `GET /api/reports/datasets` (danh mục trường đã lọc theo quyền), `POST /api/reports/run` (chạy định nghĩa, phân trang), `GET /api/reports/values?dataset=&field=` (danh sách giá trị cho popup).
- **AC:** báo cáo tồn hiện tại cho kết quả **y hệt** trước khi chuyển (cùng tập dòng, cùng trạng thái, cùng tổng); định nghĩa sai trường/toán tử trả 400; vượt 30.000 dòng trả lỗi có hướng dẫn; không ghi dữ liệu; kiểm thử trên PostgreSQL thật, gồm trường hợp nhóm + tổng hợp, ngày theo múi giờ phòng khám.

### R2 – Trình dựng 5 bước (dạng bảng) và dataset sổ kho/phiếu kho
- Giao diện 5 bước, chạy và xuất CSV (có điều kiện lọc ở đầu file).
- Thêm `inventory_ledger` và `inventory_documents`.
- **AC:** dựng được báo cáo "Tồn theo vị trí, nhóm theo vị trí, tổng số lượng" và "Bút toán xuất trong 30 ngày, nhóm theo thuốc, đếm số lần"; thay đổi bước không làm mất lựa chọn các bước khác; không hydration mismatch; smoke test route mới và route Báo cáo cũ.

### R3 – Biểu đồ và lưu báo cáo
- Biểu đồ pie/bar/line; `report_definitions`; danh sách, mở, sửa, xóa, chia sẻ theo quyền `report.manage`.
- **AC:** báo cáo lưu và mở lại cho kết quả giống lúc chạy; người không có quyền dataset không chạy được báo cáo được chia sẻ; hết hạn gói (chỉ đọc) vẫn xem/xuất được nhưng không tạo/sửa; bỏ một trường khỏi danh mục thì báo cáo cũ báo lỗi dễ hiểu.

## 10. Ngoài phạm vi

R4 (mẫu theo loại hình, cờ gói và hạn mức từ Ecosystem), R5 (gửi mail, lịch chạy tự động), Matrix, xuất Excel/PDF, dataset lâm sàng, báo cáo chéo dataset (join), RBAC đầy đủ.

## 11. Rủi ro và việc chưa xác minh

- Quy tắc trạng thái tồn (đặc biệt LOW_STOCK theo tổng tồn từng thuốc) phải chuyển sang SQL mà không đổi kết quả; đây là rủi ro lớn nhất của R1, cần test so sánh trực tiếp với báo cáo hiện tại.
- Thư viện biểu đồ chưa chọn; cần kiểm tra tương thích React Compiler và theo token màu.
- Hiệu năng truy vấn trên `inventory_ledger` khi dữ liệu lớn; có thể cần index theo thời điểm và thuốc.
- Chưa có cơ chế quyền thật; `requirePermission` hiện là điểm gắn chờ.
- Chưa xác nhận chủ phòng khám có cần chia sẻ báo cáo giữa người dùng ngay từ R3 hay để sau.
