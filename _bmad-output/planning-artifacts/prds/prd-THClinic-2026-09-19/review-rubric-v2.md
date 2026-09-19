# PRD Quality Verification — Vòng 2

## Phạm vi

Chỉ xác minh lại 5 finding mức **high** và các finding mức **medium** liên quan trực tiếp trong `review-rubric.md` dựa trên `prd.md` và `addendum.md` mới nhất. Không đánh giá lại toàn bộ PRD và không mở finding mới.

## Verdict

**PARTIAL — chưa thể đóng vòng review.** Một finding high đã được giải quyết hoàn toàn; bốn finding high đã có guardrail rõ hơn nhưng vẫn thiếu artifact hoặc quyết định đủ cụ thể để được xem là hoàn tất. Không còn finding high ở trạng thái `OPEN`.

## Xác minh 5 finding high

| # | Finding gốc | Trạng thái | Bằng chứng xác minh |
|---|---|---|---|
| H1 | Điều chỉnh toa sau phát chưa quyết định thời điểm giảm doanh thu | **RESOLVED** | PRD §2.4 UJ-3 và §4 quyết định 5 quy định delta giảm chỉ được post khi thuốc thực tế được nhận lại và chấp nhận hoàn; delta tăng chỉ được post khi phát thêm. FR-28 quy định nghĩa vụ phát thêm/nhận hoàn và các state `PENDING`, `PARTIALLY_COMPLETED`, `COMPLETED`, `CANCELLED`; FR-29 quy định hoàn một phần, thuốc không đủ điều kiện bán lại và hủy phần còn lại; FR-30 chốt `posted_at` cho delta doanh thu. Addendum §State model bắt buộc, đặc biệt bảng Hồ sơ điều chỉnh và các quy tắc sau bảng, khép kín trigger tồn kho/doanh thu cho partial/cancelled. |
| H2 | Ranh giới release chưa ánh xạ nguyên vẹn tới FR và gate | **PARTIAL** | PRD §7 đã bổ sung bảng Release → môi trường/quyền ghi → phạm vi FR → gate; FR-1 nằm ở Release A và Addendum §Ranh giới release kỹ thuật xác nhận authentication tối thiểu có từ A. Tuy nhiên FR-33 xuất hiện cả Release A (`FR-1–FR-2, FR-11–FR-21, FR-33, FR-35`) và Release B (`FR-22–FR-34`) mà chưa nói B là phạm vi tích lũy hay nghiệm thu lại. Release C ghi “toàn bộ NFR”, trong khi gate Release A đã yêu cầu authentication/backup, nên ownership nghiệm thu NFR theo release vẫn chưa nguyên vẹn. Gate A còn yêu cầu mô phỏng FEFO dù FR-24 được xếp ở B mà không chỉ rõ acceptance nào của FR-24 được kéo sớm. |
| H3 | Dữ liệu lâm sàng tối thiểu và mẫu tài liệu chưa đủ xác định Release B done | **PARTIAL** | FR-7 đã liệt kê dữ liệu khám/siêu âm tối thiểu, version mẫu và yêu cầu duyệt danh sách mẫu AppSheet; FR-10 đã chốt ba loại PDF bắt buộc, trạng thái artifact và golden-file parity; §12.1 biến việc duyệt mẫu/trường/PDF thành cổng UX Release B. Tuy nhiên FR-3 vẫn chỉ ghi “thông tin hành chính” và chưa có danh sách trường Bệnh nhân bắt buộc/tùy chọn. Danh sách mẫu, trường theo từng mẫu và bộ file chuẩn vẫn là artifact phải kiểm kê/ký duyệt ở §12.1, chưa hiện diện trong PRD/addendum hiện tại. |
| H4 | Nghiệm thu migration chưa định lượng đủ cho Cutover không mất dữ liệu | **PARTIAL** | FR-36 đã chốt đủ năm bảng, asset, manifest, disposition và `OPENING_BALANCE`; FR-37 và §11.4 đặt sai lệch bằng 0 cho mã cốt lõi, doanh thu trong phạm vi và số dư đầu kỳ; Addendum §Dữ liệu migration cần mapping quy định manifest/checksum/count/result từng dòng; FR-38 và Addendum §Runbook Cutover chốt freeze, watermark, final import và điểm không thể quay lại. Phần còn thiếu là inventory thực tế theo bảng/trường cùng record count nguồn, quy tắc mapping/lỗi cụ thể cho từng trường và tỷ lệ/ngưỡng sampling nội dung; §11.4 mới yêu cầu ngưỡng “được chủ phòng khám duyệt”, chưa ghi ngưỡng kiểm chứng được. |
| H5 | Chưa có functional-parity baseline chứng minh thay thế hoàn toàn AppSheet | **PARTIAL** | FR-40 yêu cầu ma trận đầy đủ bảng/trường-công thức/View/Action/Bot/report/asset với ba disposition và bằng chứng UAT; §11.9 cấm Cutover khi còn mục chưa phân loại. Addendum §Baseline parity khởi tạo đã tạo baseline cấp nhóm nguồn. Tuy nhiên chính baseline này vẫn để `AppSheet View/Action/Bot/report` ở mức một dòng tổng hợp và yêu cầu “ma trận đầy đủ sau khi kiểm kê live app”; chưa có inventory từng View/Action/Bot/report/capability và mapping FR hoặc phê duyệt loại bỏ. Gate đã đúng, nhưng artifact parity dùng để chứng minh gate chưa hoàn tất. |

## Medium liên quan trực tiếp

| Finding gốc | Trạng thái | Bằng chứng xác minh |
|---|---|---|
| Hạng mục mở bị gắn nhãn không chặn dù thực tế chặn UX/migration/Cutover | **RESOLVED** | PRD §12 đã đổi thành “Hạng mục mở và cổng phát hành”, phân loại rõ Cổng UX Release B, Gate Migration Release C, quyết định trước production hardening và Post-V1; mỗi mục có thời điểm/owner phù hợp. |
| Waiver và rollback Cutover chưa có giới hạn | **PARTIAL** | §11.1 liệt kê nhóm yêu cầu không được miễn trừ; FR-38 và Addendum §Runbook Cutover xác định cửa sổ rollback kết thúc tại lần mở ghi production đầu tiên. Tuy nhiên ngưỡng sampling asset/content vẫn chưa được định lượng tại §11.4, và quyền phê duyệt waiver cho các yêu cầu còn lại chưa được phát biểu thành một quy tắc riêng. |
| Success metrics thiếu protocol đo | **RESOLVED** | SM-1–SM-6 tại §9 đã có cửa sổ đo/tập mẫu, nguồn hoặc bằng chứng, owner khi cần và ngưỡng pass; FR-30 quy định điều chỉnh doanh thu thuộc ngày `posted_at`. |
| Session và audit chưa đủ bounds cho production | **RESOLVED** | NFR-11 chốt timeout tối đa 30 phút, tập sự kiện security và retention audit tối thiểu 12 tháng; FR-1–FR-2 và NFR-9 chốt truy cập xác thực và khả năng truy vết. |
| Phạm vi lịch sử hoạt động trên Web còn mở | **RESOLVED** | FR-4 yêu cầu mở lại nội dung, toa và tài liệu của từng lượt khám; FR-36 bao phủ năm bảng và asset được chọn; §12.2 yêu cầu toàn bộ dữ liệu cấu trúc cùng ảnh/PDF có tham chiếu được copy hoặc archive truy cập từ Web, file mồ côi nằm trong manifest archive. |
| Glossary/state chưa thống nhất | **PARTIAL** | PRD §3 đã thêm Điều chỉnh toa, Phiên bản, Lần thực hiện thuốc, Hồ sơ điều chỉnh, trạng thái pending/partial và Điểm không thể quay lại; Addendum §State model có mã canonical và transition. Tuy nhiên PRD chưa có mapping đầy đủ tên hiển thị tiếng Việt ↔ mã canonical cho mọi state, và thuật ngữ `P0/P1` vẫn được dùng tại §11.6 nhưng chưa định nghĩa. |

## Mục còn PARTIAL

1. **H2:** loại bỏ chồng lấn/phụ thuộc mơ hồ trong mapping Release–FR–NFR–gate.
2. **H3:** chốt trường Bệnh nhân tối thiểu và đính kèm artifact mẫu lâm sàng/PDF đã duyệt.
3. **H4:** bổ sung inventory/mapping thực tế và ngưỡng sampling migration định lượng.
4. **H5:** hoàn thành ma trận parity cấp từng View/Action/Bot/report/capability.
5. **Medium waiver/rollback:** chốt ngưỡng sampling và thẩm quyền waiver còn lại.
6. **Medium glossary/state:** hoàn thiện mapping state và định nghĩa `P0/P1`.

## Mục còn OPEN

Không có.
