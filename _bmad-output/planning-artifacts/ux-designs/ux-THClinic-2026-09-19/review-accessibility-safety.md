# Accessibility & Safety Review — TH Clinic UX

## Verdict

**Adequate, cần bổ sung bốn guardrail trước khi final.** Nền tảng WCAG, keyboard/focus và text-not-color đã đúng; các thao tác tác động tồn/doanh thu cần contract thông báo và xác nhận chi tiết hơn.

## Findings

- **high** FEFO allocation và adjustment delta chưa quy định semantic table/list, khiến screen reader khó liên kết thuốc–lô–số lượng. *Fix:* định nghĩa header/caption và accessible row labels.
- **high** Confirm dialog cho phát/hủy/hoàn chưa bắt buộc nêu lượng tồn và doanh thu bị tác động. *Fix:* summary before confirm; focus vào tiêu đề; trả focus về trigger khi đóng.
- **medium** Session expiry chưa nêu cách giữ draft và route quay lại. *Fix:* lưu draft an toàn, yêu cầu đăng nhập lại, trở về đúng lượt khám.
- **medium** Print preview cần tiêu đề tài liệu, version và text thay thế cho ảnh siêu âm; không dựa chỉ vào hình ảnh/PDF canvas. *Fix:* cung cấp document landmark, heading và metadata đọc được.
