# Review — Data integrity and security

## Verdict

Pass for development-only scope; production blocked by deferred auth decision.

## Findings

1. HTTP caller có thể giả mạo `performedBy` khi chưa có authentication; endpoint không được nối production.
2. Database cần CHECK `qty_on_hand >= 0`, `qty_delta != 0` và type/sign consistency.
3. Không log toàn bộ request hoặc database error detail; log id, error code và correlation metadata.
4. `performedBy` có thể là dữ liệu nhận diện nhân viên; retention/access policy phải được quyết định trước production.

## Resolution

Giữ development-only constraint, thêm database constraints và log convention; auth/retention vẫn deferred rõ ràng.
