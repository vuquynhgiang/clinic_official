# Quy tắc miền INV-001

## Ledger entry

- Loại hỗ trợ trong slice đầu tiên: `NHAP`, `XUAT`.
- `qtyDelta` phải khác `0`.
- `NHAP` dùng `qtyDelta > 0`; `XUAT` dùng `qtyDelta < 0`.
- Khóa số dư là bộ ba `locationId`, `medicineId`, `lotId`.
- `idempotencyKey` là duy nhất và bắt buộc cho mọi command ghi.

## Atomicity

- Tạo ledger và cập nhật số dư trong một transaction PostgreSQL.
- Lỗi validation, thiếu reference hoặc tồn không đủ phải rollback toàn bộ.
- Không cung cấp API sửa hoặc xóa ledger.

## Acceptance examples

| Trường hợp | Kỳ vọng |
|---|---|
| `NHAP +100` vào số dư chưa có | Tạo ledger và số dư `100` |
| `XUAT -30` sau đó | Tạo ledger và số dư `70` |
| `XUAT -71` khi còn `70` | Báo `INSUFFICIENT_STOCK`, không đổi dữ liệu |
| Gửi lại cùng `idempotencyKey` | Trả kết quả ledger cũ, số dư vẫn giữ nguyên |
| `NHAP -10`, `XUAT +10` hoặc delta `0` | Báo lỗi validation, không đổi dữ liệu |

