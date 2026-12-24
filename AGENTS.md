<!-- bmad:context -->
<!-- Verified 2026-09-29 against 7debc30. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->

## TH Clinic

Phần mềm quản lý phòng khám, đang chuyển dần từ AppSheet/Google Sheets sang Next.js/Prisma/PostgreSQL. Phạm vi hiện tại đã vượt xa slice khởi điểm INV-001 (chỉ ledger tồn kho): Epic 1 (đăng nhập, app shell) đã `done`; Epic 2 (toàn bộ nghiệp vụ kho — danh mục thuốc, phiếu nhập/kiểm kê/chuyển kho/xuất kho, cảnh báo, báo cáo) và Epic 3 (lâm sàng — bệnh nhân, lượt khám, toa thuốc, FEFO) đa số ở trạng thái `review` (xem `_bmad-output/implementation-artifacts/sprint-status.yaml`). Có thêm app mobile Expo/React Native scaffold ở `apps/mobile/`, đọc cùng API backend.

Kiến trúc hệ thống cũ và quy tắc migrate: `thclinic.md`. Kế hoạch tồn kho — lưu ý đây là kế hoạch triển khai trên nền **AppSheet** (tiền đề lịch sử), không phải kiến trúc Web hiện tại: `TH_Clinic_KeHoach_TrienKhai_TonKho.md`. Artifact BMAD (spec, review, context) trong `_bmad-output/`.

## Policy — không được phá vỡ

- AppSheet/Google Sheets vẫn là **production source of truth** cho đến khi từng giai đoạn migration được nghiệm thu; ứng dụng Web chưa dual-write dữ liệu production.
- Không sửa cấu trúc 5 bảng production gốc (AppSheet) trước khi giai đoạn 0 hoàn tất.
- Không ghi trực tiếp vào `stock_by_location`; mọi biến động tồn kho phải đi qua `inventory_ledger`, thông qua hàm ghi dùng chung `postLedgerEntryInTransaction`.
- `inventory_ledger` là append-only — có trigger database chặn `UPDATE`/`DELETE`, không chỉ chặn ở tầng ứng dụng. Sửa sai lịch sử phải tạo bút toán mới (điều chỉnh, hoặc correction đảo ngược cho operation), không sửa đè.
- Xuất kho theo toa (FEFO) **không** chạy khi kê toa, lưu nháp hay hoàn thành phiếu khám. Hoàn thành phiếu khám (`POST /api/clinical/visits/:id/complete`) chỉ chốt `Visit` DRAFT → CONFIRMED và toa (cấp mã đơn quốc gia), **không trừ kho, không kiểm tra tồn, không tính tiền thuốc**. Bệnh nhân quyết định mua thuốc nào tại phòng khám thì **quầy dược** (quyền `pharmacy.dispense`, `POST /api/pharmacy/sales`) bán thuốc: chọn dòng và số lượng (mua một phần, quay lại mua tiếp), xuất kho FEFO qua `postLedgerEntryInTransaction` và ghi thanh toán trong cùng một transaction Serializable (`pharmacy_sales`, mã `BT<ddMMyy>-<NNN>`). Tiền thuốc thu riêng ở quầy dược, không nằm trong tiền phải thu của phiếu khám (trừ toa của phiếu đã hoàn thành theo quy trình cũ: `prescriptions.billed_with_visit = true`, giữ nguyên cách tính và bút toán cũ). Hủy phiếu bán thuốc hoàn kho bằng bút toán `NHAP` **mới** đúng lô/vị trí đã xuất (nguồn: `pharmacy_sale_lines.allocations`). Phiếu khám đã bán thuốc thì **không mở lại/hủy được** cho tới khi hủy các phiếu bán thuốc. Mở lại hoặc hủy phiếu của toa theo quy trình cũ vẫn hoàn kho theo kết quả phân bổ lưu ở `prescription_dispense_requests` và chuyển toa thành toa mới. Preview (`/prescription/preview`, `/api/pharmacy/preview`) chỉ đề xuất, không ghi ledger.
- Ghi ledger và cập nhật số dư phải nằm trong cùng một database transaction.

## Where things are

- Kiến trúc & migrate: `thclinic.md` · Kế hoạch tồn kho (AppSheet-track): `TH_Clinic_KeHoach_TrienKhai_TonKho.md`
- Tài liệu kỹ thuật chi tiết (nguồn tham chiếu chính khi cần biết "hoạt động thế nào"): `docs/` — `architecture.md` (stack, phân lớp, transaction, idempotency), `data-model.md` (bảng, ràng buộc DB), `inventory.md` (cơ chế ledger/phiếu kho), `inventory-flows.md` (luồng theo màn hình), `clinical.md` (bệnh nhân/lượt khám/toa), `api.md`, `development.md`.
- BMAD planning artifacts: `_bmad-output/planning-artifacts/` · Implementation artifacts (spec từng story, code review, deferred-work backlog): `_bmad-output/implementation-artifacts/`
- Lõi ghi ledger dùng chung cho mọi phiếu kho: `src/server/inventory/application/post-ledger-entry.ts`, `src/server/inventory/adapters/prisma-inventory-repository.ts`. Phiếu nhập/kiểm kê/chuyển/xuất: `src/server/inventory/adapters/prisma-inventory-document-repository.ts`, `prisma-inventory-receipt-repository.ts`. Operation & correction: `prisma-inventory-operation-repository.ts`.
- Nghiệp vụ lâm sàng (bệnh nhân, lượt khám, toa thuốc): `src/server/clinical/`
- App mobile (Expo/React Native): `apps/mobile/` — xem `apps/mobile/README.md`
- Schema & migration: `prisma/`

## Running and verifying

- Node.js 24.11.x (`.nvmrc`). `docker compose up -d db db-test` khởi động PostgreSQL dev/test; máy dev cá nhân có thể dùng Postgres native thay vì Docker, miễn `.env`/`.env.test` trỏ đúng.
- `npm test` chỉ chạy khi `.env.test` trỏ tới local database `thclinic_test` — có guard chặn URL development/production trước khi migrate và reset.
- Kiểm tra trước khi coi là xong: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Test integration chạy trên PostgreSQL thật, không mock DB.
- Sau thay đổi lớn về package/migration/CI, chạy `bmad-project-context` để refresh block này (nội dung trong `<!-- bmad:context -->` sẽ bị ghi đè khi refresh).

## Conventions

**Dữ liệu & backend**
- Không lưu cột dereference hoặc dữ liệu tính lại được (vd tổng tiền toa) song song với nguồn tính — chỉ giữ một nguồn sự thật; nếu cần cache, đọc luôn từ cache đó chứ không tính lại song song.
- Mọi thao tác ghi có thể retry phải idempotent (idempotency key + request hash); dùng lại `withTransactionRetry`/`isRetryableTransactionError` đã có thay vì viết lại vòng lặp riêng.
- Chọn lô xuất kho theo FEFO (hạn dùng sớm nhất → ngày nhập đầu sớm nhất → số lô → vị trí → id) và kiểm tra đủ tồn trước khi ghi ledger.
- Vị trí/thuốc `active=false` chặn mọi ghi ledger mới (kể cả lúc xác nhận phiếu, không chỉ lúc tạo nháp) — **trừ** bước reverse của Correction và bước hoàn kho khi hủy/mở lại phiếu khám, cố ý bỏ qua check active vì sửa sai lịch sử không nên bị chặn bởi trạng thái hiện tại của vị trí.
- Nghiệp vụ có xem/tạo/sửa/hủy dùng mô hình phiếu có mã + trạng thái truy vết; chỉ phiếu `DRAFT` được sửa/hủy trực tiếp, phiếu đã post giữ nguyên lịch sử ledger, sửa sai phải qua correction. Mã phiếu (`<prefix><ddMMyy>-<NNN>`) luôn do backend cấp trong transaction tạo phiếu; client chỉ hiển thị preview, không tự làm source of truth.
- Ngày giờ tách hai loại, dùng helper `src/shared/clinic-date.ts`, không tự dựng `new Date(y,m,d)` hay `getDate()` theo giờ local server:
  - Thời điểm (`createdAt`, `performedAt`) lưu `timestamptz` UTC, API trả ISO 8601 có offset.
  - Ngày lịch (hạn dùng, ngày sinh, ngày phiếu, ngày khám) lưu `@db.Date`, API truyền `YYYY-MM-DD` không timezone, backend chỉ đọc bằng `getUTC*`/`toISOString`, frontend format bằng `formatDateOnlyVi`.
  - "Hôm nay"/ngày nghiệp vụ luôn do backend xác định theo `CLINIC_TIME_ZONE` (`Asia/Ho_Chi_Minh`), không dùng timezone client gửi lên.

**UI**
- Bố cục compact: không lặp lại nhóm header ba dòng (eyebrow + tiêu đề + mô tả) nếu tên menu đã hiển thị trong shell; ưu tiên đưa bảng/form lên ngay sau toolbar.
- Tiêu đề modal form gọn một dòng: icon badge nhỏ (Edit khi sửa, Plus khi tạo mới, hoặc icon phù hợp ngữ cảnh khác như Eye cho xem chi tiết, Search cho popup chọn) + tên hành động, dùng chung component `src/app/components/modal-title.tsx` (`ModalTitle`). Không lặp lại kiểu "eyebrow viết hoa + tiêu đề" của cùng một thông tin trong một modal.
- Mọi màu đi qua design token trong `globals.css` (`--primary`, `--primary-dark`, `--ink`, `--muted`, `--surface`, `--line`...), không hardcode mã hex — token đã tự đổi giá trị theo `[data-theme="dark"]` nên hardcode sẽ phá parity sáng/tối. `--primary` là tông chủ đạo xanh ngọc (teal) lấy từ logo TH, dùng cho nút primary/brand mark/trạng thái active; `--primary-dark` là teal đậm hơn, dùng cho liên kết/nhấn phụ; `--primary-tint` là nền nhạt của tông chủ đạo. Ngoại lệ bắt buộc dùng giá trị màu thật: `colorPrimary`/`colorLink` của antd trong `src/app/theme-provider.tsx` và `src/app/global-error.tsx` (không có token CSS) — giữ khớp với `globals.css` khi đổi tông.
- **Form chuẩn (mọi form tạo/sửa/xem ở popup hoặc trang, trừ Phiếu khám):** dùng `<Form {...STD_FORM_PROPS}>` (`src/app/components/std-form.ts`): nhãn bên trái 190px, ô nhập chỉ gạch dưới (không viền, không nền tô, kể cả theme tối), dấu `*` sau nhãn, các hàng không kẻ ngang; chia nhóm bằng tiêu đề `<h3 className="std-section">` (màu `--primary`, kẻ ngang bên dưới). Popup: `centered`, **không** chặn đóng khi bấm ra ngoài, thân cuộn trong `std-form-scroll` để nút Lưu luôn nằm trong khung; form có nhiều nhóm có tab neo ngang ở đầu (`SectionTabs`/`SectionAnchor`/`useSectionNav` trong `src/app/components/std-form-nav.tsx`): bấm tab thì cuộn tới nhóm, và nhóm đầu tiên **không** vẽ tiêu đề riêng vì tên nó đã là tab đầu. Lưới `Row`/`Col` bên trong tự được dàn thành một cột bởi CSS `.std-form`.
- Không dùng khối `Alert` tô màu (vàng/xanh/đỏ có nền và viền) để hiển thị ghi chú, cảnh báo hay trạng thái chung trong trang. Dùng dòng chữ ngắn gọn màu muted đặt dưới nội dung liên quan (vd các mục còn thiếu của đơn thuốc quốc gia). Giá và thành tiền chỉ hiện ở tab Chi phí và thanh toán của phiếu khám, không lặp ở tab Cận lâm sàng hay Toa thuốc. Nút hành động chính của một khối (vd Thêm thuốc) đặt ở góc phải dòng tiêu đề của khối.
- Form theo nhóm chiếm toàn bộ chiều ngang, field trong nhóm dùng CSS grid cột thẳng hàng; field span nhiều cột phải tính tổng `span` khớp `column` của hàng đó (antd `Descriptions`/grid tự chia hàng theo tổng span, lệch sẽ warning hoặc vỡ layout).
- Field bắt buộc có dấu `*` đỏ đặt **sau** label (không đặt trước), cùng dòng với label, dùng wrapper label riêng để không rớt hàng. `globals.css` đã đổi dấu `*` mặc định của antd (`rules: required`) sang sau label; form tự vẽ dấu `*` (với `requiredMark={false}`) cũng đặt sau.
- List dạng bảng: card full-width, scroll ngang khi cần, kéo thả đổi cột, kéo mép resize, lưu preference client-side, phân trang khi danh sách có thể tăng. Action trong bảng dùng icon + tooltip + `aria-label`. Thứ tự/độ rộng cột chỉ là presentation preference, không đổi contract dữ liệu backend.
- Với phiếu kho (Nhập/Kiểm kê/Chuyển/Xuất): detail chọn qua popup bảng tồn theo vị trí (checkbox, chọn nhiều, tìm kiếm), dùng chung quy tắc table UI ở trên. Sau khi tải lại bằng API, normalize field theo subtype (`countCode/countDate`, `transferCode/transferDate`, `dispatchCode/dispatchDate`) về contract UI chung.
- Khi form có dữ liệu legacy (vd `birthYear` của bệnh nhân), giữ giá trị backend cần thiết khi lưu để không vô tình xóa dữ liệu cũ — đặc biệt khi bớt field khỏi form: bỏ hẳn key đó khỏi payload thay vì gửi chuỗi rỗng, nếu backend coi field vắng mặt là "giữ nguyên giá trị cũ" (partial update).

**Lâm sàng**
- Phân biệt `Visit` và `Version`: mỗi lần bệnh nhân quay lại tạo một `Visit` mới để tính tái khám; version là bản kế nhiệm sau khi đã "chốt" — **version hóa chưa tồn tại**: `Visit.status` chuyển `DRAFT` → `CONFIRMED` duy nhất qua "hoàn thành phiếu" (không trừ kho, xem policy trên); mở lại (`/reopen`) đưa chính phiếu về `DRAFT`, hủy (`/cancel`) chuyển sang `CANCELLED`, chưa có version kế nhiệm; phần version hóa/gắn ảnh thuộc Story 3.5 (`spec-3-5-gan-anh-va-chot-phien-ban-luot-kham.md`), còn `backlog`. Trước khi story đó triển khai, không nới lỏng guard "chỉ sửa được lượt khám DRAFT" ở backend — guard này tồn tại để chuẩn bị cho tính bất biến của phiếu đã chốt.

## Known pitfalls

- Không đọc preference từ `localStorage` trực tiếp trong render client component nếu làm HTML server/client khác nhau; dùng snapshot cache + subscription/hydration phù hợp để tránh hydration mismatch.
- File tự sinh (`next-env.d.ts`, block `nextjs-agent-rules` bên dưới) do tooling ghi lại mỗi lần `next dev`/`next build` chạy — commit cùng thay đổi liên quan thay vì cố loại khỏi diff, vì loại ra chỉ khiến nó tái xuất hiện uncommitted ở lần chạy sau.

- Lược đồ đang chuyển sang `tenant_id` (xem `docs/data-model.md`, mục "Nhiều tenant"): không chạy `prisma migrate dev` (schema cố ý lệch DB ở chỉ mục duy nhất); không dùng `delegate.upsert` ở bảng có khóa theo tenant, dùng `upsertBy`/`allocateDailySequence` trong `src/server/shared/upsert.ts`.

## Cross-role execution discipline

Áp dụng cho mọi role/agent trong repository (BA, PM, Architect, UX, Dev, QA, agent điều phối):

- Nêu rõ giả định quan trọng; chỉ ra mơ hồ và trade-off trước khi chọn hướng xử lý. Nếu mơ hồ làm thay đổi kết quả materially, dừng lại hỏi thay vì tự quyết.
- Chọn giải pháp đơn giản nhất đáp ứng đúng yêu cầu đã giao; không tự mở rộng scope, thêm abstraction/configurability hay refactor không liên quan.
- Thay đổi nhỏ, có thể truy nguyên: mỗi dòng sửa phục vụ trực tiếp outcome, tuân thủ style hiện có, không sửa dữ liệu/tài liệu ngoài phạm vi.
- Định nghĩa tiêu chí thành công quan sát được trước khi làm; verify bằng test/validation phù hợp; báo cáo rõ giới hạn và phần chưa xác minh.

Theo role: BA/PM biến giả định thành quyết định/acceptance criteria có owner, không tự quyết thay chủ phòng khám khi thiếu dữ liệu nghiệp vụ. Architect/UX ưu tiên contract/state/source of truth, không đẩy quyết định sản phẩm chưa chốt sang Dev. Dev/QA triển khai đúng slice được giao, ưu tiên test mục tiêu, không sửa code lân cận không cần thiết. Agent điều phối chia việc theo phạm vi không chồng lấn, không để nhiều agent cùng sửa một file.

## Model routing theo role

Bảng routing chi tiết: `_bmad-output/planning-artifacts/agent-model-routing.md`. Mặc định dùng model nhẹ cho đọc/đối chiếu/review/test generation; chỉ dùng model mạnh hơn (suy luận sâu) cho quyết định kiến trúc/UX tổng hợp và slice rủi ro cao (transaction, migration, FEFO, versioning). Không thay thế human gate cho quyết định nghiệp vụ, sign-off hay parity audit.

## Cross-story regression gate

- Story mới phải giữ được acceptance flow của story đã `done`, không chỉ chạy test file mới của chính nó.
- Epic 1 tối thiểu phải chạy được flow `đăng nhập → trang chủ / (Trợ lý AI, thay Dashboard cũ) → mở route clinic → đăng xuất → đăng nhập lại`, cả khi có và không có session.
- Story thêm route/layout phải có smoke test cho route mới lẫn regression route cũ; phát hiện conflict phải sửa trước khi chuyển story sang `done`.
- Reset test database phải reset đúng thứ tự các bảng auth/audit/nghiệp vụ liên quan để test isolation không che giấu lỗi tích hợp.

<!-- /bmad:context -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
