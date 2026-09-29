<!-- bmad:context -->
<!-- Verified 2026-09-27 against 3b2f0a6. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->

## TH Clinic

Hệ thống quản lý phòng khám đang chuyển dần từ AppSheet/Google Sheets sang Web/PostgreSQL (Next.js/Prisma). Phạm vi hiện tại đã vượt slice INV-001 Inventory Ledger ban đầu: Epic 1 (đăng nhập, app shell) đã `done`; Epic 2 (toàn bộ nghiệp vụ tồn kho — danh mục thuốc, phiếu nhập/kiểm kê/chuyển kho/xuất kho, cảnh báo, báo cáo) và Epic 3 (lâm sàng — bệnh nhân, lượt khám, toa thuốc, FEFO) đa số đang ở trạng thái `review` (xem `_bmad-output/implementation-artifacts/sprint-status.yaml`); ngoài ra có app mobile Expo/React Native scaffold tại `apps/mobile/`. Kiến trúc hiện trạng và đích đến nằm trong `thclinic.md`; kế hoạch tồn kho trên nền AppSheet (tiền đề, không phải kiến trúc Web hiện tại) nằm trong `TH_Clinic_KeHoach_TrienKhai_TonKho.md`; artifact BMAD trong `_bmad-output/`.

## Policy

- Giữ AppSheet/Google Sheets là production source of truth cho đến khi từng giai đoạn migration được nghiệm thu.
- Không sửa cấu trúc 5 bảng production gốc trước khi giai đoạn 0 hoàn tất.
- Không ghi trực tiếp vào `STOCK_BY_LOCATION`; mọi biến động tồn kho phải đi qua `INVENTORY_LEDGER`.
- `INVENTORY_LEDGER` là append-only; không update hoặc delete lịch sử kho.
- Giai đoạn xuất kho từ kê toa phải chạy xác nhận thủ công trước khi bật tự động.

## Where things are

- Kiến trúc và quy tắc migrate: `thclinic.md`
- Kế hoạch tồn kho, Definition of Done và test case: `TH_Clinic_KeHoach_TrienKhai_TonKho.md`
- BMAD planning artifacts: `_bmad-output/planning-artifacts/`
- BMAD implementation artifacts: `_bmad-output/implementation-artifacts/`
- Inventory mutation path (lõi ledger dùng chung cho mọi phiếu kho): `src/server/inventory/application/post-ledger-entry.ts`, `src/server/inventory/adapters/prisma-inventory-repository.ts`, `src/server/inventory/adapters/prisma-inventory-document-repository.ts` (phiếu nhập/kiểm kê/chuyển kho/xuất kho)
- HTTP entry point: `src/app/api/inventory/ledger/route.ts`; schema/migration: `prisma/`
- Nghiệp vụ lâm sàng (bệnh nhân, lượt khám, toa thuốc): `src/server/clinical/`
- App mobile (Expo/React Native, đọc dữ liệu qua cùng API): `apps/mobile/` — xem `apps/mobile/README.md`

## Running and verifying

- Dùng Node.js 24.11.x (`.nvmrc`); `docker compose up -d db db-test` khởi động PostgreSQL development/test.
- `npm test` chỉ chạy sau khi `.env.test` trỏ tới local database `thclinic_test`; guard sẽ chặn URL development/production trước migration và reset.
- Kiểm tra bằng `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; test integration dùng PostgreSQL thật.
- Dùng `bmad-project-context` để refresh block này sau thay đổi lớn về package, database migration hoặc CI.

## Conventions that differ from defaults

- Không lưu các cột dereference hoặc dữ liệu có thể tính lại; dùng quan hệ, truy vấn hoặc backend computation.
- Mỗi lần đóng phiên nhập kho phải idempotent, không được phát sinh ledger trùng khi retry.
- Chọn lô xuất kho theo FEFO và kiểm tra đủ tồn tại vị trí trước khi ghi ledger.
- Thay đổi tồn kho và cập nhật số dư phải nằm trong cùng database transaction.
- Các màn hình menu dùng bố cục compact: không lặp lại nhóm header ba dòng `eyebrow + tiêu đề màn hình + mô tả` nếu tên menu/sub-menu đã hiển thị trong shell; ưu tiên đưa bảng hoặc form lên ngay sau toolbar.
- Áp dụng cùng design token và component behavior cho toàn hệ thống: màu chủ đạo xanh, theme sáng/tối phải có parity, màu nền/chữ/border/control phải đi qua token; không hardcode màu làm hỏng một theme.
- Form theo nhóm phải chiếm toàn bộ chiều ngang; các field trong cùng nhóm dùng grid có cột thẳng hàng, responsive và không làm lệch layout.
- Field bắt buộc phải có dấu `*` màu đỏ nằm cùng dòng với label; dùng wrapper label riêng để helper text hoặc dấu bắt buộc không bị rớt xuống thành một hàng field mới.
- Form hồ sơ bệnh nhân dùng một nhóm `Thông tin bệnh nhân`, grid 3 cột: dòng 1 gồm Mã hồ sơ/Họ tên/Giới tính, dòng 2 gồm Số điện thoại/Ngày sinh/Tỉnh-Thành, dòng 3 gồm Xã-Phường/Địa chỉ chi tiết (Địa chỉ chiếm 2 cột để không để trống ô), dòng 4 gồm Ghi chú full-width; không hiển thị trường Năm sinh trên UI. Khi form có dữ liệu legacy, giữ giá trị backend cần thiết để không vô tình xóa dữ liệu khi lưu.
- Với list dạng bảng, ưu tiên card full-width có scroll ngang khi cần; hỗ trợ kéo thả đổi vị trí cột, kéo mép để resize, lưu preference phía client, và pagination khi danh sách có thể tăng.
- Action trong bảng dùng icon có tooltip và `aria-label`; nút tạo mới đặt ngoài card danh sách khi việc đó giúp card dữ liệu giữ trọn chiều rộng; nút primary/search dùng style xanh thống nhất.
- Thứ tự và độ rộng cột chỉ là presentation preference, không được làm thay đổi contract dữ liệu backend.
- Ngày giờ tách hai loại, dùng helper trong `src/shared/clinic-date.ts`, không tự dựng `new Date(y, m, d)` hoặc dùng `getDate()` theo giờ local server:
  - Thời điểm (`createdAt`, `performedAt`...) lưu `timestamptz` UTC, API trả ISO 8601 có offset/`Z`, frontend hiển thị theo giờ local.
  - Ngày lịch (hạn dùng, ngày sinh, ngày phiếu, ngày khám) lưu `@db.Date`, API truyền chuỗi `YYYY-MM-DD` không kèm timezone; backend biểu diễn bằng `Date` 00:00 UTC và chỉ đọc bằng `getUTC*`/`toISOString`; frontend format bằng `formatDateOnlyVi`, không `toLocaleDateString()` theo timezone trình duyệt.
  - "Hôm nay"/ngày nghiệp vụ (prefix mã phiếu, ngày mặc định, kiểm tra hạn dùng) do backend xác định theo `CLINIC_TIME_ZONE` (`Asia/Ho_Chi_Minh`), không dùng timezone client gửi lên.
- Nghiệp vụ có xem/tạo mới/chỉnh sửa/hủy phải được biểu diễn bằng phiếu có mã và trạng thái truy vết; danh sách đặt button `Thêm mới` bên ngoài, mở popup nhập liệu, và mọi thao tác gọi đúng code/API của phiếu đó. Chỉ phiếu nháp được chỉnh/hủy trực tiếp; phiếu đã post phải giữ lịch sử ledger và đi qua correction nếu cần.
- Với mọi phiếu kho (Nhập kho, Kiểm kê, Chuyển kho, Xuất kho), mã phiếu hiển thị read-only trong popup và phải do backend cấp theo prefix + ngày nghiệp vụ + số tăng dần; client chỉ hiển thị preview, không tự làm source of truth. Sau khi tải lại bằng API, phải normalize các field subtype (`countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate`) về contract UI chung để không mất mã/ngày và không phát sinh `Invalid Date` hoặc lỗi edit.
- Detail của phiếu kho phải chọn qua popup dạng bảng tồn theo vị trí: checkbox ở cột đầu, chọn nhiều, tìm kiếm, OK để fill detail; sau đó người dùng nhập số thực tế/số lượng tương ứng. Popup và bảng detail dùng cùng quy tắc table UI: kéo thả cột, resize cột, lưu preference; giữ đồng nhất giữa cả ba nghiệp vụ.
- Với nghiệp vụ lâm sàng, phân biệt `Visit` và `Version`: mỗi lần bệnh nhân quay lại tạo một `Visit` mới để tính tái khám; version chỉ là bản kế nhiệm của cùng Visit sau khi đã chốt. Không đếm draft hoặc version như một lần tái khám; bản đã chốt không sửa đè mà phải tạo version mới có liên kết kế nhiệm.

## Known pitfalls

- Không đọc preference từ `localStorage` trực tiếp trong render client component nếu làm HTML server/client khác nhau; dùng snapshot được cache và cơ chế subscription/hydration phù hợp để tránh hydration mismatch.

<!-- /bmad:context -->

## Cross-role execution discipline

Áp dụng cho mọi role/agent trong repository (BA, PM, Architect, UX, Dev, QA và agent điều phối), khi phân tích, thiết kế, code, review hoặc kiểm thử:

- Nêu rõ giả định quan trọng; chỉ ra mơ hồ và trade-off trước khi chọn hướng xử lý. Nếu mơ hồ làm thay đổi kết quả materially, dừng để xin quyết định.
- Chọn giải pháp đơn giản nhất đáp ứng yêu cầu đã giao; không tự mở rộng scope, thêm abstraction/configurability hoặc refactor không liên quan.
- Giữ thay đổi nhỏ và có thể truy nguyên: mỗi dòng/chỉnh sửa phải phục vụ trực tiếp outcome; tuân thủ style hiện có; không sửa dữ liệu/tài liệu ngoài phạm vi.
- Định nghĩa tiêu chí thành công quan sát được trước khi thực hiện; kiểm tra bằng test/validation phù hợp; báo cáo rõ giới hạn và phần chưa xác minh.

Role-specific guidance:

- BA/PM: biến giả định và trade-off thành quyết định, acceptance criteria hoặc open item có owner; không tự quyết thay chủ phòng khám khi thiếu dữ liệu nghiệp vụ.
- Architect/UX: ưu tiên contract, state, source of truth và dependency; không đẩy quyết định sản phẩm chưa chốt sang Dev.
- Dev/QA: triển khai/test đúng slice được giao, ưu tiên test mục tiêu và không sửa code lân cận không cần thiết.
- Agent điều phối: chia việc theo phạm vi không chồng lấn, không để nhiều agent cùng sửa một file, review kết quả trước khi tích hợp.

## Model routing theo role

- Dùng bảng routing chi tiết tại `_bmad-output/planning-artifacts/agent-model-routing.md`.
- Mặc định dùng Gemini Flash Medium cho đọc/đối chiếu/review/test generation; chỉ dùng Gemini Pro High hoặc Claude Sonnet Thinking cho quyết định architecture/UX tổng hợp và slice transaction, migration, FEFO, versioning có rủi ro cao.
- Không dùng Opus/Sol mặc định; khi model không khả dụng dùng fallback đã ghi trong bảng và truyền summary/artifact path giữa các role.

Các nguyên tắc này là quy tắc repository-level; skill riêng của role chỉ cần bổ sung checklist đặc thù, không cần sao chép lại toàn bộ nội dung.

## Cross-story regression gate

- Mỗi story mới phải giữ được acceptance flow của các story đã `done`; không chỉ chạy test file mới.
- Với Epic 1, Definition of Done tối thiểu phải chạy flow `đăng nhập → Dashboard → mở route clinic → đăng xuất → đăng nhập lại`, gồm cả trạng thái có session và không có session.
- Story thêm route hoặc layout phải có smoke test/kiểm tra trực tiếp cho route mới và regression route cũ; nếu phát hiện conflict phải sửa trước khi chuyển story sang `done`.
- Khi reset test database, mọi bảng auth/audit và dữ liệu nghiệp vụ liên quan phải được reset đúng thứ tự để test isolation không che giấu lỗi tích hợp.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
