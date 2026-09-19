# Domain red-team verification — vòng 2

## Verdict

**PARTIAL — 6 RESOLVED, 2 PARTIAL, 0 OPEN.** Các blocker về timing doanh thu/tồn, cancel, partial return/additional dispense, idempotency, opening balance và point-of-no-return đã được đóng ở mức product contract. State machine vẫn thiếu semantics rõ cho lần thực hiện thất bại/retry; watermark vẫn chưa đủ xác định để chứng minh không mất hoặc nhập trùng dữ liệu xuyên nhiều nguồn.

## Xác minh blocker

### 1. State machine — PARTIAL

PRD đã tách `Phiên bản lượt khám`, `Phiên bản toa thuốc`, `Hồ sơ điều chỉnh` và `Lần thực hiện thuốc`; Addendum đã công bố ba vòng đời riêng cùng các trạng thái `PENDING`, `PARTIALLY_COMPLETED`, `COMPLETED`, `CANCELLED` và chặn nhiều Hồ sơ điều chỉnh cùng mở. Tuy nhiên chưa có trạng thái hoặc semantics được công bố cho một lần phát thêm/nhận hoàn bị lỗi, đang retry hoặc thất bại vĩnh viễn. NFR-4 đóng hành vi idempotent của command nhưng không cho biết trạng thái nghiệp vụ/khả năng quan sát của lần thực hiện lỗi.

**Dẫn chiếu:** `prd.md` §3 “Thuật ngữ chuẩn”, §4 quyết định 4 và 7, FR-28–FR-29, NFR-4; `addendum.md` §“State model bắt buộc cho downstream”.

### 2. Timing doanh thu và tồn kho — RESOLVED

Sau khi toa đã phát, doanh thu giảm chỉ tại phần thuốc thực nhận và chấp nhận hoàn; doanh thu tăng chỉ tại phần thực phát thêm. Cùng các sự kiện thực hiện đó, hoàn hợp lệ làm tăng tồn và phát thêm làm giảm tồn. Phần chưa thực hiện không làm đổi doanh thu hoặc tồn. Posting tài chính có `service_date`, `posted_at` và nguồn phiên bản.

**Dẫn chiếu:** `prd.md` UJ-3, §4 quyết định 5, FR-28–FR-30; `addendum.md` §“Hồ sơ điều chỉnh và nghĩa vụ thực hiện”.

### 3. Cancel/void sau khi đã phát — RESOLVED

Vô hiệu hóa hồ sơ lâm sàng, giảm doanh thu, hoàn tiền và thu hồi thuốc đã được tách thành hành động riêng. `VOIDED` không tự động reverse tiền hoặc thuốc; nếu toa đã phát, phần giảm đi qua Hồ sơ điều chỉnh, và thuốc chưa thu hồi không tự động làm giảm doanh thu.

**Dẫn chiếu:** `prd.md` FR-9, FR-28–FR-29; `addendum.md` §“Phiên bản lượt khám”, trạng thái `VOIDED`.

### 4. Partial return/additional dispense — RESOLVED

Mỗi nghĩa vụ `RETURN` hoặc `ADDITIONAL_DISPENSE` theo dõi số yêu cầu, số hoàn tất và số còn lại bằng đơn vị cơ sở. Hồ sơ có trạng thái hoàn thành một phần; doanh thu và tồn chỉ thay đổi theo lượng thực hiện. Phần hoàn còn lại có thể bị hủy có lý do mà không tạo giảm doanh thu; thuốc không bán lại đi qua tồn không khả dụng rồi hủy, tránh trừ tồn hai lần.

**Dẫn chiếu:** `prd.md` định nghĩa “Lần thực hiện thuốc”, FR-28–FR-29; `addendum.md` §“Hồ sơ điều chỉnh và nghĩa vụ thực hiện”.

### 5. Idempotency — RESOLVED

Contract đã định nghĩa scope khóa, fingerprint payload, replay kết quả gốc, conflict khi cùng khóa/khác payload, xử lý retry đồng thời, timeout sau commit và retention. NFR-4 đồng thời yêu cầu nguyên tử tại ranh giới command làm thay đổi doanh thu hoặc tồn.

**Dẫn chiếu:** `prd.md` FR-8, FR-17, FR-19, FR-25, FR-36 và NFR-4; `addendum.md` §“Hợp đồng idempotency dùng chung”.

### 6. Opening balance — RESOLVED

Số dư đầu kỳ bắt buộc được tạo thành batch ledger bất biến `OPENING_BALANCE` gắn với manifest/cutover ID, không ghi trực tiếp vào Số dư tồn. Import cùng gói dữ liệu là idempotent, re-import không được cộng chồng và đối soát `OPENING_BALANCE` phải có sai lệch bằng 0 trước Cutover.

**Dẫn chiếu:** `prd.md` FR-36–FR-37, §11 điều kiện 4; `addendum.md` §“Guardrail bắt buộc” và §“Dữ liệu migration cần mapping”.

### 7. Watermark và final delta — PARTIAL

Trình tự Cutover đã đúng thứ tự: khóa đường ghi AppSheet, tắt/chờ Bot, ghi watermark/checksum từng nguồn, export, import manifest/delta cuối, đối soát rồi mới mở Web. Tuy nhiên tài liệu chưa định nghĩa watermark có thẩm quyền của từng nguồn là timestamp, revision hay row marker nào; cũng chưa đưa tiêu chí kiểm thử cho một snapshot nhất quán xuyên năm bảng khi các nguồn không có transaction chung. Cụm “export nhất quán” vì vậy chưa đủ để chứng minh không bỏ sót hoặc nhập trùng thay đổi sát Cutover.

**Dẫn chiếu:** `prd.md` FR-38, §7 Release C, §11 điều kiện 7; `addendum.md` §“Runbook Cutover tối thiểu”, bước 1–4.

### 8. Point-of-no-return và rollback boundary — RESOLVED

Điểm không thể quay lại được định nghĩa là lần đầu mở quyền ghi production trên Web. Trước mốc này có thể hủy Cutover và mở lại AppSheet; sau mốc này chỉ restore/forward-fix trên Web, trừ khi đã có reverse migration được kiểm chứng và diễn tập.

**Dẫn chiếu:** `prd.md` §3 “Điểm không thể quay lại”, FR-38, §10; `addendum.md` §“Runbook Cutover tối thiểu”, bước 5–7.

## Mục còn PARTIAL/OPEN

- **PARTIAL:** State machine — thiếu semantics/trạng thái quan sát được cho lần thực hiện phát thêm hoặc nhận hoàn bị lỗi, retry và thất bại vĩnh viễn.
- **PARTIAL:** Watermark — chưa định nghĩa marker có thẩm quyền theo từng nguồn và tiêu chí snapshot nhất quán xuyên nguồn.
- **OPEN:** Không có.
