# Review — Adversarial seams

## Verdict

Pass with fix.

## Attack

Hai implementation cùng tuân thủ AD-4 có thể serialize payload theo thứ tự field khác nhau và tạo `requestHash` khác nhau cho cùng command. Điều này làm retry hợp lệ bị báo conflict.

Một implementation khác có thể tạo một stock row cho cùng bộ ba bằng ID khác nếu không có composite unique constraint.

## Resolution

- Canonical fingerprint dùng danh sách field cố định theo thứ tự đã định, sau validation và trước transaction.
- Database bắt buộc unique `(location_id, medicine_id, lot_id)`.
