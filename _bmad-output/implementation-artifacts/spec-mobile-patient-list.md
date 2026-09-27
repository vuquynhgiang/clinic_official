---
title: 'Phát triển trang bệnh nhân trên mobile'
type: 'feature'
created: '2026-09-27'
status: 'in-review'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '1f27a69e2f83b2b06d217b23421e6fe37228b799'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Màn hình Bệnh nhân trên Expo hiện chỉ là placeholder nên người dùng mobile chưa thể tra cứu hồ sơ bệnh nhân.

**Approach:** Xây dựng danh sách bệnh nhân mobile dùng lại API `/api/clinical/patients`, hỗ trợ tìm kiếm theo mã hồ sơ, họ tên hoặc số điện thoại, kéo để làm mới, phân trang tải thêm, trạng thái loading/error/empty và hiển thị các thông tin chính trong card compact.

**Boundaries & Constraints**

**Always:** Gửi request qua `mobileFetch` để dùng access/refresh token; giữ API và contract backend hiện tại; giao diện hoạt động trên màn hình Android nhỏ; hiển thị ngày sinh, giới tính, điện thoại và trạng thái theo dữ liệu API.

**Never:** Không thêm migration hoặc endpoint mới; không triển khai tạo/sửa hồ sơ trong story này; không lưu dữ liệu bệnh nhân cục bộ ngoài cache query.

</frozen-after-approval>

## Code Map

- `apps/mobile/app/(tabs)/patients.tsx` -- màn hình placeholder cần thay bằng danh sách bệnh nhân.
- `apps/mobile/lib/api.ts` -- `mobileFetch<T>` xử lý Bearer access token và refresh token; phải tái sử dụng.
- `src/app/api/clinical/patients/route.ts` -- GET yêu cầu đăng nhập, nhận `page`, `pageSize`, `search` và trả `{ items, page, pageSize, total, totalPages }`.
- `src/server/clinical/application/patient-service.ts` -- `PatientRecord` định nghĩa dữ liệu hồ sơ trả về.
- `apps/mobile/app/(tabs)/_layout.tsx` -- tab route đã có màn hình `patients`.

## Tasks & Acceptance

**Execution:**
- [x] `apps/mobile/app/(tabs)/patients.tsx` -- thay placeholder bằng query/list UI có tìm kiếm, pagination, refresh và trạng thái lỗi.
- [x] `apps/mobile/app/(tabs)/patients.tsx` -- định dạng card bệnh nhân compact, không làm thay đổi API contract.

**Acceptance Criteria:**
- Given người dùng đã đăng nhập, when mở tab Bệnh nhân, then app tải trang đầu từ `/api/clinical/patients` và hiển thị loading rồi danh sách hoặc empty state.
- Given người dùng nhập từ khóa và bấm tìm kiếm, when request thành công, then danh sách được thay bằng kết quả phù hợp và phân trang reset về trang 1.
- Given còn trang tiếp theo, when kéo gần cuối danh sách, then app tải thêm mà không làm mất các dòng đã có.
- Given access token hết hạn, when API trả 401, then `mobileFetch` refresh token và retry request tối đa một lần.
- Given API lỗi hoặc mất mạng, when tải danh sách, then app hiển thị thông báo lỗi và nút thử lại.

## Implementation Notes

- Dùng `FlatList` với `onEndReached` để tải thêm theo `totalPages`; refresh kéo xuống gọi lại trang đầu.
- Bổ sung `@types/node` và khai báo `types: ["node"]` cho typecheck mobile vì `lib/api.ts` đọc `process.env.EXPO_PUBLIC_API_URL`.
- Expo export Android đã bundling thành công với 1,018 modules; lần chạy trong sandbox bị `spawn EPERM` nên cần quyền ngoài sandbox.

## Review Triage Log

- carried manual review -- false/none: danh sách dùng `mobileFetch`, có guard chống request cũ, refresh và pagination; không phát hiện lỗi mới trong phạm vi story.

## Verification

**Commands:**
- `npx tsc --noEmit` trong `apps/mobile` -- expected: không có lỗi mới do màn hình bệnh nhân.
- `npx expo export --platform android` trong `apps/mobile` -- expected: bundling thành công.
