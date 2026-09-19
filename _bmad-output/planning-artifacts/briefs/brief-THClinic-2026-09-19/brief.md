---
title: 'Product Brief — TH Clinic Web Platform'
status: draft
created: '2026-09-19'
updated: '2026-09-19'
---

# Product Brief: TH Clinic Web Platform

## Tóm tắt điều hành

TH Clinic là nền tảng web nội bộ để thay thế dần AppSheet trong vận hành một phòng khám siêu âm nhỏ. Hệ thống phục vụ chính chủ phòng khám/bác sĩ, người vừa khám bệnh vừa quản lý vận hành, kho thuốc và theo dõi doanh thu.

Mục tiêu không phải tạo một hệ thống enterprise ngay từ đầu mà là xây một sản phẩm đủ đầy, đơn giản và đáng tin cậy để phòng khám có thể vận hành hằng ngày. AppSheet/Google Sheets vẫn là production source of truth trong thời gian migration; mỗi module chỉ được chuyển sang Web/PostgreSQL sau khi có kiểm thử và nghiệm thu.

## Vấn đề

Luồng hiện tại phụ thuộc AppSheet, Google Sheets, Google Drive và các công thức/bot phân tán. Cách này giúp bắt đầu nhanh nhưng làm dữ liệu khó kiểm toán, các cột dereference dễ lệch, tồn kho khó đảm bảo atomic, và việc mở rộng báo cáo hoặc giao diện phụ thuộc vào giới hạn của nền tảng.

Với quy mô chỉ một bác sĩ, 4–5 lượt khám mỗi ngày, vấn đề chính không phải throughput mà là giảm thao tác lặp, tránh sai dữ liệu và có một luồng vận hành nhất quán từ bệnh nhân → khám/siêu âm → kê toa → kho → báo cáo.

## Giải pháp

Xây một ứng dụng web modular monolith với các capability chính:

- Hồ sơ bệnh nhân và lịch sử khám.
- Ghi nhận lượt khám/siêu âm và kết quả.
- Kê toa, chi tiết thuốc và tính tiền.
- Danh mục thuốc, barcode, vị trí, lô và tồn kho.
- Phiên nhập kho có xác nhận, ledger append-only và số dư theo vị trí/lô.
- Gợi ý xuất kho theo FEFO, bắt đầu bằng xác nhận thủ công.
- Báo cáo doanh thu, tồn kho và cảnh báo thuốc sắp hết hạn.
- Kết xuất/in phiếu kết quả theo luồng hiện có sau khi nghiệp vụ lõi ổn định.

Mỗi bước migration giữ AppSheet/Google Sheets làm nguồn hiện tại cho đến khi dữ liệu, nghiệp vụ và Definition of Done của bước đó được nghiệm thu.

## Điểm khác biệt

- Tập trung vào trải nghiệm một người dùng: ít màn hình, thao tác nhanh, không xây workflow/phân quyền phức tạp trước khi cần.
- Đặt tính đúng đắn dữ liệu lên trước tốc độ migration: ledger, idempotency, transaction và audit trail là nền tảng của kho.
- Loại bỏ dữ liệu dereference có thể tính lại; dùng quan hệ và backend computation để tránh lệch dữ liệu.
- Migration theo vertical slice, có thể chạy song song với AppSheet thay vì chuyển đổi big-bang.

Đây không phải lợi thế độc quyền về công nghệ; lợi thế thực tế là hiểu sâu quy trình của chính phòng khám và triển khai vừa đủ cho quy mô nhỏ.

## Người dùng

### Người dùng chính

Chủ phòng khám/bác sĩ, hiện là người dùng duy nhất. Người dùng cần hoàn thành nhanh các việc sau trong một ngày:

- tra cứu bệnh nhân và lịch sử khám;
- tạo lượt khám, ghi nhận kết quả siêu âm;
- kê toa và hoàn tất thanh toán;
- kiểm tra thuốc còn lại, nhập thuốc và xử lý thuốc sắp hết hạn;
- xem doanh thu và các số liệu vận hành cơ bản.

### Quy mô ban đầu

- 1 người dùng.
- 4–5 lượt khám mỗi ngày.
- Khoảng 100 loại thuốc.
- 1 kho, 1 kệ, 4 tầng.

## Tiêu chí thành công

- Người dùng có thể hoàn thành trọn vẹn một lượt khám trên web mà không cần nhập lại cùng dữ liệu ở nhiều nơi.
- Hồ sơ bệnh nhân, lượt khám, kết quả, đơn thuốc và doanh thu liên kết được bằng quan hệ dữ liệu rõ ràng.
- Nhập/xuất kho không tạo tồn âm, không nhân đôi khi retry, và có lịch sử audit.
- Có thể xem tồn theo thuốc/lô/vị trí và nhận biết thuốc sắp hết hạn.
- Báo cáo doanh thu cơ bản khớp với giao dịch đã chốt.
- Mỗi module chuyển khỏi AppSheet chỉ sau khi có test, đối soát và nghiệm thu rõ ràng.

## Phạm vi phiên bản đầu tiên

### Trong phạm vi

1. Nền tảng web/PostgreSQL và quy ước migration.
2. Inventory Ledger — đã triển khai ở INV-001.
3. Chuẩn hóa danh mục thuốc, barcode và vị trí.
4. Phiên nhập kho có đóng phiên idempotent.
5. Hồ sơ bệnh nhân, lượt khám/siêu âm và chi tiết kê toa.
6. Liên kết kê toa với xuất kho có xác nhận thủ công trước khi tự động.
7. Báo cáo doanh thu cơ bản và báo cáo tồn.
8. Cảnh báo hạn dùng và tồn dưới mức tối thiểu.
9. In/kết xuất phiếu kết quả theo template phù hợp.

### Ngoài phạm vi hiện tại

- Multi-tenant, nhiều chi nhánh hoặc nhiều kho.
- Phân quyền nhiều vai trò và authentication production hoàn chỉnh trong INV-001.
- Tích hợp thanh toán online, bảo hiểm, kế toán hoặc bệnh viện bên ngoài.
- Tự động xuất kho từ kê toa ngay từ ngày đầu.
- Migration toàn bộ production data trước khi từng giai đoạn được nghiệm thu.

## Lộ trình capability

| Thứ tự | Epic | Mục tiêu |
|---|---|---|
| 1 | Inventory Ledger | Nền tảng tồn kho atomic, idempotent, audit được — đã hoàn tất INV-001 |
| 2 | Catalog & Locations | Chuẩn hóa thuốc, barcode, vị trí và dữ liệu đầu vào |
| 3 | Receiving Session | Nhập kho theo phiên, đóng phiên tạo ledger NHẬP |
| 4 | Clinic Core | Bệnh nhân, lượt khám, siêu âm và kê toa |
| 5 | Manual Stock Issue | Gợi ý FEFO và xác nhận xuất kho thủ công |
| 6 | Reports & Alerts | Doanh thu, tồn kho, hạn dùng và min-stock |
| 7 | Production Migration | Đối soát, cutover từng module và giảm dần phụ thuộc AppSheet |

## Tầm nhìn

Trong 2–3 năm, TH Clinic trở thành hệ thống vận hành chính của phòng khám: một giao diện web đơn giản nhưng đáng tin cậy, dữ liệu y tế và vận hành có lịch sử rõ ràng, báo cáo đủ dùng, và các quy trình kho/khám/in được nối liền. Việc mở rộng nhiều người dùng hoặc nhiều chi nhánh chỉ được thực hiện khi mô hình kinh doanh thực sự cần, không làm phức tạp hóa phiên bản nhỏ hiện tại.

## Giả định và câu hỏi mở cho PRD

- **[ASSUMPTION]** Phiên bản đầu tiên chỉ có một người dùng và một cơ sở; chưa cần multi-tenant hoặc RBAC nhiều vai trò.
- **[ASSUMPTION]** Ứng dụng web có thể chạy nội bộ/development trong giai đoạn đầu; authentication production là gate trước khi mở cho người dùng thật.
- Cần chốt mức chi tiết của hồ sơ bệnh nhân và mẫu kết quả siêu âm.
- Cần chốt quy tắc doanh thu: giao dịch được tính khi tạo, khi chốt hay khi in phiếu.
- Cần chốt nghiệp vụ cho location `active = false`.
- Cần chốt chiến lược đối soát và thời điểm chuyển source of truth từng module.
