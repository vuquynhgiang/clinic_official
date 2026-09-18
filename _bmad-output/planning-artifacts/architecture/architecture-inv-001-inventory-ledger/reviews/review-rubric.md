# Review — Good-spine rubric

## Verdict

Pass with fixes.

## Findings

1. **High:** Spine chưa buộc database bảo vệ `lot` thuộc đúng `medicine`; hai adapter tuân thủ AD hiện tại vẫn có thể tạo ledger với cặp sai.
2. **High:** Quy tắc dấu của `qty_delta` mới nằm ở companion, chưa có database constraint để chặn bypass adapter.
3. **Medium:** Composite uniqueness của số dư cần được ghi thành invariant, không chỉ suy ra từ mô hình.
4. **Medium:** HTTP status mapping cần cố định để client và test không chọn khác nhau.

## Resolution

Thêm AD-7 về database-enforced invariants và mở rộng error convention.
