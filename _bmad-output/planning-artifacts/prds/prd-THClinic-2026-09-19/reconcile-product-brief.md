# Đối soát Product Brief với PRD — TH Clinic Web

## Phạm vi đối soát

- **Input nguồn:** `briefs/brief-THClinic-2026-09-19/brief.md`
- **Tài liệu đích:** `prd.md` và `addendum.md`
- **Nguyên tắc:** chỉ ghi nhận nội dung quan trọng bị thiếu, lệch hoặc được nâng phạm vi mà không có căn cứ trong Product Brief. Báo cáo này không sửa PRD.

## Kết luận

PRD giữ đúng tầm nhìn cốt lõi: một ứng dụng web cho một bác sĩ, nối hồ sơ bệnh nhân, khám/siêu âm, kê toa, kho, doanh thu, cảnh báo và in tài liệu. Tuy nhiên, PRD đã thay đổi đáng kể chiến lược migration từ cutover theo module sang một cutover toàn hệ thống, đồng thời bổ sung nhiều workflow và tiêu chí vận hành không được Product Brief xác lập. Một khoảng trống quan trọng vẫn còn là migration tệp/PDF hiện lưu trên Google Drive.

## Gaps

### GAP-01 — Chiến lược source of truth và cutover bị đổi từ theo module sang toàn hệ thống

**Mức độ:** Critical — ảnh hưởng trực tiếp tới kiến trúc migration, release plan và tiêu chí nghiệm thu.

**Product Brief nêu:**

- AppSheet/Google Sheets tiếp tục là production source of truth trong thời gian migration.
- Mỗi module chỉ chuyển sang Web/PostgreSQL sau khi test, đối soát và nghiệm thu.
- Migration theo vertical slice và có thể chạy song song với AppSheet.

**PRD/addendum nêu:**

- Web chỉ trở thành nguồn sự thật sau một Cutover, khi đã đạt đủ phạm vi chức năng.
- AppSheet được đóng băng và sau Cutover không còn đường ghi; Release C mới thực hiện migration/cutover.
- `SM-C2` coi “ghi kép kéo dài” là điều cần tránh và điều kiện Cutover yêu cầu toàn bộ FR-1–FR-38 được nghiệm thu hoặc có waiver.

**Khoảng lệch:** Product Brief mô tả ownership chuyển dần theo từng module; PRD mô tả ownership đổi tại một mốc toàn hệ thống. Hai mô hình dẫn tới cách thiết kế đồng bộ, rollback, chia release và vận hành song song khác nhau.

**Cần xử lý:** Xác nhận quyết định mới là cutover toàn hệ thống hay vẫn cutover theo module. Nếu đây là quyết định sau Product Brief, cần ghi nó vào nguồn quyết định/memlog và cập nhật Product Brief ở vòng sau; nếu không, PRD cần được xem lại trước kiến trúc.

### GAP-02 — Workflow sửa/hủy toa sau phát và hoàn thuốc là nâng scope lớn

**Mức độ:** High — thêm state machine, nghiệp vụ tài chính và nhiều giao dịch kho mới.

**Product Brief nêu:** kê toa, tính tiền, xuất kho theo FEFO và xác nhận phát thuốc thủ công trước khi tự động hóa. Brief không xác lập quy trình sửa toa đã chốt/đã phát.

**PRD bổ sung:**

- `UJ-3`, `FR-9`, `FR-27`–`FR-29`: versioning toa/lượt khám, hủy sau chốt, phát thêm, hoàn thuốc, phân loại thuốc trả lại đủ/không đủ điều kiện và điều chỉnh doanh thu theo chênh lệch.
- State model `RETURN_PENDING` và `ADDITIONAL_DISPENSE_PENDING` trong addendum.

**Khoảng nâng scope:** Đây là một capability hoàn chỉnh chứ không chỉ là chi tiết acceptance của kê toa. Nó chưa có căn cứ trong Product Brief và làm Release B lớn hơn đáng kể.

**Cần xử lý:** Giữ capability này nếu đã có quyết định nghiệp vụ sau Brief, nhưng cần liên kết tới quyết định đó và xác nhận nó là bắt buộc cho V1. Đồng thời cần định nghĩa chính sách hoàn tiền và điều kiện thuốc được nhập lại trước UX/architecture.

### GAP-03 — Nghiệp vụ kho được mở rộng ngoài roadmap của Product Brief

**Mức độ:** High — ảnh hưởng domain model, loại ledger entry, test matrix và thời lượng Release A.

**Product Brief nêu:** danh mục/barcode/vị trí, lô và hạn dùng, nhập kho, ledger, tồn, FEFO, xuất thủ công, báo cáo và cảnh báo.

**PRD bổ sung:**

- `FR-19`: phiên kiểm kê và điều chỉnh chênh lệch.
- `FR-20`: chuyển vị trí, hủy thuốc hỏng/hết hạn và trả nhà cung cấp.
- `FR-26`: cho phép override FEFO có lý do.
- Addendum đưa count/correction thành điều kiện của Release A.

**Khoảng nâng scope:** Các nghiệp vụ này hợp lý để kho vận hành đầy đủ, nhưng không xuất hiện trong phạm vi hoặc capability roadmap của Brief. Đặc biệt, trả nhà cung cấp và xử lý thuốc không đủ điều kiện là các quy trình mới cần business rule riêng.

**Cần xử lý:** Xác nhận danh sách nghiệp vụ kho tối thiểu bắt buộc trước cutover và nghiệp vụ nào có thể hoãn. Nếu giữ toàn bộ, Product Brief/backlog cần phản ánh rõ phần tăng scope này.

### GAP-04 — Các cam kết bảo mật, backup và cutover định lượng chưa có căn cứ nguồn

**Mức độ:** High — các con số trở thành release gate và tạo chi phí vận hành.

**Product Brief nêu:** authentication production là gate trước khi dùng thật; module cần test, đối soát và nghiệm thu. Brief chưa đặt con số cụ thể cho session, backup, retention, RPO/RTO hoặc pilot.

**PRD bổ sung:**

- `FR-1`–`FR-2`: đăng nhập, timeout cấu hình và audit log.
- `NFR-10`–`NFR-12`: backup hằng ngày, giữ 30 ngày, RPO 24 giờ, RTO 4 giờ và cảnh báo lỗi trong ngày.
- Điều kiện Cutover yêu cầu restore drill, năm ngày chạy thử và không còn lỗi P0/P1.
- `FR-38` yêu cầu lưu AppSheet chỉ đọc trong một thời hạn chưa xác định.

**Khoảng nâng scope/lệch nội bộ:** Đây là các yêu cầu tốt nhưng chưa được Product Brief phê chuẩn. Ngoài ra, PRD đưa `FR-1`–`FR-2` vào Release A trong khi addendum mô tả authentication/operations hardening ở Release C, nên ranh giới “đăng nhập tối thiểu” và “hardening production” chưa rõ.

**Cần xử lý:** Xác nhận các giá trị định lượng và phân tách rõ authentication tối thiểu của Release A với production hardening của Release C. Các giá trị chưa được xác nhận nên được đánh dấu assumption hoặc open item thay vì release gate cố định.

### GAP-05 — Thiếu phạm vi migration Google Drive, ảnh y khoa và PDF lịch sử

**Mức độ:** High — có thể ngăn mục tiêu thay thế hoàn toàn hệ thống cũ.

**Product Brief nêu:** hiện trạng phụ thuộc AppSheet, Google Sheets và Google Drive; sản phẩm mới cần kết xuất/in phiếu và thay thế hệ thống cũ sau nghiệm thu.

**PRD/addendum nêu:**

- `FR-5` và `FR-10` quản lý tệp/ảnh và PDF mới.
- `FR-35` nói nhập Bệnh nhân, Lượt khám, Danh mục thuốc, “dữ liệu liên quan” và số dư đầu kỳ, nhưng không yêu cầu nhập hoặc liên kết tệp Google Drive/PDF lịch sử.
- Danh sách mapping migration trong addendum không có file, Drive ID, checksum, quyền truy cập hoặc manifest tệp.
- Câu hỏi mở chỉ hỏi dữ liệu lịch sử nào cần hiển thị, chưa nêu cách bảo toàn tài liệu hiện hữu.

**Khoảng thiếu:** Có thể migrate dữ liệu bảng thành công nhưng vẫn phải mở Google Drive/AppSheet để xem tài liệu cũ, trái với mục tiêu thay thế hoàn toàn nếu tài liệu lịch sử là một phần của vận hành.

**Cần xử lý:** Trước kiến trúc migration, kiểm kê loại tệp/PDF hiện có và quyết định rõ: migrate binary, chỉ lưu liên kết read-only, hay lưu archive độc lập. Cần acceptance về số lượng tệp, khả năng truy cập và xử lý link hỏng.

## Nội dung đã được PRD làm rõ đúng hướng

- PRD sửa cách diễn đạt “INV-001 đã hoàn tất” thành nền tảng ledger ở development trong addendum, tránh hiểu nhầm rằng capability tồn kho đã hoàn chỉnh.
- Các nguyên tắc append-only ledger, chống tồn âm, idempotency, FEFO backend và xác nhận phát thuốc thủ công nhất quán với Product Brief.
- Quy mô một người dùng, 4–5 lượt khám/ngày, khoảng 100 thuốc, một kho/một kệ/bốn tầng được giữ nguyên.
- Các nhóm chức năng cốt lõi về bệnh nhân, khám/siêu âm, kê toa, doanh thu, tồn kho, hạn dùng và in tài liệu đều có mặt trong PRD.

## Gate đề xuất

Không nên khóa architecture/epics cho migration trước khi giải quyết GAP-01 và GAP-05. GAP-02–GAP-04 có thể giữ trong PRD nếu có quyết định sản phẩm sau Product Brief, nhưng cần bổ sung nguồn quyết định và đánh dấu rõ phần nào là yêu cầu V1 đã phê chuẩn.
