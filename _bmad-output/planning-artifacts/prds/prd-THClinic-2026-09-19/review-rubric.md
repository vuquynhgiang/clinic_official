# PRD Quality Review — TH Clinic Web (Final Gate)

## Overall verdict

**Good — đủ decision-ready để chốt làm baseline cho UX, Architecture và Sprint Planning.** PRD đã đóng các rủi ro sản phẩm quan trọng về thời điểm ghi doanh thu/tồn, versioning, FEFO, idempotency, điều chỉnh sau phát và Cutover. Các dữ liệu chưa thu thập từ AppSheet/source export được mô tả đúng là release gate có owner và tiêu chí chặn, không còn là khoảng trống mà downstream phải tự suy đoán.

Không có finding critical hoặc high. Kết quả: Decision-readiness — **strong**; Substance over theater — **strong**; Strategic coherence — **strong**; Done-ness clarity — **adequate**; Scope honesty — **strong**; Downstream usability — **adequate**; Shape fit — **strong**.

## Decision-readiness — strong

Các quyết định nền tảng ở §4 phân tách rõ chốt lượt khám, phát thuốc, doanh thu, tồn kho và điều chỉnh. §7 quy định release tích lũy, môi trường và quyền ghi; §11 xác định điều kiện Cutover, nhóm không được waiver và Điểm không thể quay lại.

### Findings

Không có.

## Substance over theater — strong

Nội dung bám sát quy mô một bác sĩ, 4–5 lượt khám/ngày, khoảng 100 thuốc và các rủi ro thật của dữ liệu sức khỏe, kho theo lô và migration. NFR có ngưỡng cụ thể; không có persona hoặc innovation theater.

### Findings

Không có.

## Strategic coherence — strong

Thesis “một chuỗi nghiệp vụ khép kín, có xác nhận và không mất lịch sử” xuyên suốt hành trình, FR, release và success metrics. Counter-metrics ngăn hai shortcut nguy hiểm: bỏ xác nhận và ghi kép kéo dài.

### Findings

Không có.

## Done-ness clarity — adequate

FR-1–FR-40 đều có hệ quả kiểm thử được. Luồng có rủi ro cao nêu rõ transaction, retry, state, snapshot và điều kiện thất bại. Các artifact AppSheet parity, migration inventory và clinical template baseline cung cấp oracle cho các gate sau.

### Findings

- **medium** Dữ liệu live AppSheet và source export chưa hoàn tất (`appsheet-parity-matrix.md`, `migration-inventory.md`) — đây là blocker của Release C, không phải blocker chốt requirements baseline. *Fix:* hoàn thành qua Epic 6 trước Cutover; không hạ gate hoặc tự điền dữ liệu giả.
- **medium** Golden PDF và sign-off danh sách mẫu lâm sàng chưa hoàn tất (`clinical-template-baseline.md`) — đây là blocker UAT Release B. *Fix:* chủ phòng khám ký duyệt trước khi nghiệm thu story in/UX Clinic Core.

## Scope honesty — strong

Ngoài phạm vi V1 rõ ràng; assumption file upload có owner và thời điểm xác nhận. Các capability AppSheet chưa audit không bị giả định là đã bao phủ mà được giữ trong parity matrix với trạng thái chặn.

### Findings

Không có.

## Downstream usability — adequate

Thuật ngữ, FR/NFR/UJ/SM và các cross-reference nhất quán; state lỗi/retry và P0/P1 đã được định nghĩa. Epic/Story đã ánh xạ đủ FR-1–FR-40.

### Findings

- **low** UJ dùng vai trò “Bác sĩ” thay cho tên nhân vật. Với internal tool một người dùng, điều này không làm giảm khả năng triển khai. *Fix:* không bắt buộc; chỉ bổ sung tên khi chạy UX walkthrough nếu giúp giao tiếp.

## Shape fit — strong

Capability-spec kết hợp năm hành trình trọng yếu phù hợp brownfield internal tool một người vận hành. Mức rigor cao là hợp lý vì có dữ liệu sức khỏe, tài chính, tồn kho và Cutover khỏi production AppSheet.

### Findings

Không có.

## Mechanical notes

- FR-1–FR-40 liên tục và đã có story coverage.
- Assumption index roundtrip đầy đủ.
- Không còn `[NOTE FOR PM]`, TODO hoặc placeholder trong PRD chính.
- Các release gate chưa hoàn tất được giữ ở artifact phụ với trạng thái rõ ràng.
