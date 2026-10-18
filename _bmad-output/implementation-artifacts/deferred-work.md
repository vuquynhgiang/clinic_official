- source_spec: `_bmad-output/implementation-artifacts/spec-inv-001-inventory-ledger.md`
  summary: (Đã quyết định 2026-09-28) `active = false` cấm mọi ghi ledger tại vị trí/thuốc đó. Guard đã thêm vào `postLedgerEntryInTransaction` (hàm lõi dùng chung cho ledger đơn lẻ, phiếu nhập, kiểm kê, chuyển kho, xuất kho), ném `INACTIVE_REFERENCE`.
  evidence: Semantics này đã được enforce nhất quán ở mọi luồng phiếu thật từ trước (receipts, count/transfer/dispatch, operation, tạo lô); `disableLocation()` chỉ cho tắt vị trí khi tồn = 0, xác nhận đây là hành động "khai tử" chứ không phải cờ hiển thị. Chỉ endpoint legacy `/api/inventory/ledger` là còn thiếu guard này trước khi sửa.
- source_spec: `_bmad-output/implementation-artifacts/spec-inv-001-inventory-ledger.md`
  summary: (Đã xử lý 2026-09-28) Nghiệp vụ thay thế/mới của operation (`TRANSFER`/`DISPOSE`/`SUPPLIER_RETURN`, kể cả replacement của `CORRECTION`) đã gộp về dùng chung `postLedgerEntryInTransaction`, nên đã có guard `active`. `POST /api/inventory/adjustments` đã retire hoàn toàn (route, service, repository, domain, test, và component frontend orphan `count-management.tsx` đều đã xóa) vì UI đã chuyển hẳn sang phiếu Kiểm kê ở `/inventory/count`, cùng dùng bảng `inventory_adjustment_requests` qua `confirmCount`.
  evidence: Riêng phần **reverse** của `CORRECTION` cố ý giữ logic riêng (`applyReversalLedger`), không check active — quyết định nghiệp vụ: sửa sai lịch sử không nên bị chặn bởi trạng thái hiện tại của vị trí/thuốc. Bảng `inventory_adjustment_requests` (Prisma model `InventoryAdjustmentRequest`) vẫn giữ nguyên, vì `confirmCount` trong `prisma-inventory-document-repository.ts` vẫn dùng chung bảng này — chỉ endpoint/repository độc lập cũ bị xóa, không đụng tới schema.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-update-danh-muc-thuoc.md`
  summary: Chốt mapping nghiệp vụ cho đơn vị legacy ngoài HỘP/CÁI/VỈ trước migration production.
  evidence: Migration hiện fail an toàn khi gặp giá trị không biết để tránh tự quy đổi sai đơn vị; development hiện chỉ có dữ liệu HỘP.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-update-danh-muc-thuoc.md`
  summary: Bổ sung component/browser test và keyboard reorder cho table column preferences.
  evidence: Hiện đã có unit test helper và manual browser check, nhưng repository chưa có UI test harness; keyboard reorder nên đi cùng table component dùng chung.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-xem-ton-va-the-kho.md`
  summary: Bổ sung UI/browser test cho Tồn kho, thẻ kho, submenu và persistence tùy chỉnh bảng.
  evidence: API/integration, typecheck, lint và build đã pass; repository chưa có UI test harness để kiểm chứng rendered interaction và localStorage boundary.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-xem-ton-va-the-kho.md`
  summary: Đánh giá snapshot transaction cho truy vấn tồn và thẻ kho khi hệ thống có nhiều người dùng.
  evidence: Hiện items/count và stock/ledger đọc qua các query riêng; phạm vi hiện tại một bác sĩ và read-only, nhưng workload đồng thời lớn có thể cần RepeatableRead.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-6-kiem-ke-dieu-chinh-ton.md`
  summary: Bổ sung browser/UI contract test cho workspace Kiểm kê, preview, xác nhận và tương tác bảng.
  evidence: Repository chưa có UI test harness; typecheck, lint, integration test và build đã kiểm chứng backend/API contract nhưng chưa tự động kiểm chứng rendered interaction.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-6-kiem-ke-dieu-chinh-ton.md`
  summary: Bổ sung fault-injection test cho rollback khi lỗi phát sinh sau khi một dòng điều chỉnh đã update.
  evidence: Implementation chạy trong một transaction nguyên tử và validate stale cho toàn bộ dòng trước khi update; chưa có harness để ép lỗi giữa vòng lặp trong integration test.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-7-chuyen-vi-tri-huy-tra-nha-cung-cap.md`
  summary: Bổ sung browser/UI contract test cho workspace Xử lý kho, correction preview, retry interaction và compact header của các màn hình inventory.
  evidence: Backend integration, database constraints, typecheck, lint và production build đã pass; repository chưa có UI test harness để tự động kiểm chứng rendered interaction, payload từ component và localStorage boundary.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-8-canh-bao-han-dung-ton-thap-va-bao-cao-ton.md`
  summary: Bổ sung browser/UI contract test cho workspace Cảnh báo, Báo cáo tồn và deep-link mở đúng dòng thẻ kho.
  evidence: Backend integration, typecheck, lint và build kiểm chứng API/domain; repository chưa có UI test harness để tự động kiểm chứng rendered interaction, download error state và deep-link auto-open.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-persisted-warehouse-documents.md`
  summary: Bổ sung browser/UI contract test cho popup phiếu, notification refresh, focus/keyboard interaction và persistence cột của ba workspace phiếu mới.
  evidence: Backend integration đã kiểm chứng lifecycle, transaction và idempotency; repository chưa có UI test harness, hiện cần manual browser verification.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-persisted-warehouse-documents.md`
  summary: Thay thuật toán cấp mã phiếu count+1 bằng sequence/lock chuyên dụng trước khi bật nhiều người dùng hoặc nhiều worker đồng thời.
  evidence: Phạm vi hiện tại một bác sĩ và lưu lượng nhỏ; unique constraint vẫn chặn mã trùng nhưng request cạnh tranh có thể nhận lỗi retryable thay vì tự retry.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-persisted-warehouse-documents.md`
  summary: Hợp nhất workspace correction của operation cũ vào màn hình Chuyển kho mới, sau khi chốt UX cho sửa sai phiếu đã post.
  evidence: Phiếu mới khóa sau CONFIRMED và giữ ledger; API correction cũ vẫn tồn tại, nhưng UI hiện ưu tiên document workflow mới và chưa đưa correction cũ vào cùng popup.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-document-form-consistency.md`
  summary: Bổ sung enforcement FEFO cho luồng Xuất kho ở backend trước khi bật xuất tự động từ kê toa.
  evidence: Popup hiện cho chọn dòng tồn theo vị trí theo yêu cầu người dùng; FEFO phải được chốt và enforce ở domain/backend, không nên chỉ sắp xếp UI.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-document-form-consistency.md`
  summary: Hợp nhất component bảng Detail editor với table preference dùng chung để kéo thả cột, resize và hỗ trợ keyboard.
  evidence: Popup chọn Detail đã có reorder/resize; bảng Detail editor hiện giữ layout compact hiện hữu, còn keyboard table harness chưa có trong repository.
- source_spec: `_bmad-output/implementation-artifacts/spec-epic-2-document-form-consistency.md`
  summary: Thêm browser/component test tự động cho popup Detail và ba route phiếu kho.
  evidence: Đã kiểm tra thủ công trên Chrome cả Kiểm kê, Chuyển kho, Xuất kho; Vitest hiện chạy Node và repository chưa có UI test harness.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-tim-va-tao-ho-so-benh-nhan.md`
  summary: Bổ sung browser/UI test tự động cho workspace Bệnh nhân, duplicate warning, candidate deep-link và persistence cột.
  evidence: Đã smoke test thủ công bằng Playwright cho login, create, duplicate warning, edit, theme, logout/login và inventory regression; repository chưa có UI test harness trong npm test.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-tim-va-tao-ho-so-benh-nhan.md`
  summary: Đánh giá privacy-minimized projection cho danh sách bệnh nhân và cơ chế khóa duplicate khi concurrent create khác idempotency key.
  evidence: V1 vẫn chạy một bác sĩ; API có duplicate warning/confirm nhưng chưa có policy cứng cho shared phone hoặc transaction lock theo identity, và list hiện trả thêm address/notes để hỗ trợ edit trực tiếp.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-tim-va-tao-ho-so-benh-nhan.md`
  summary: Bổ sung database CHECK cho birthDate/birthYear và hardening localStorage khi trình duyệt chặn storage.
  evidence: Invariant hiện được enforce tại domain/API và smoke test; chưa thêm DB constraint vì mọi mutation đi qua service, còn các màn hình inventory cũng dùng localStorage trực tiếp theo pattern hiện hữu.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-tao-workspace-luot-kham-va-toa-thuoc.md`
  summary: Bổ sung browser/component test tự động cho flow chọn bệnh nhân, tạo lượt khám và mở workspace bốn khu vực.
  evidence: Browser smoke đã kiểm chứng flow end-to-end; repository chưa có UI/component test harness trong npm test nên chưa tự động hóa rendered interaction.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-tao-workspace-luot-kham-va-toa-thuoc.md`
  summary: Bổ sung fault-injection integration test cho rollback nếu lỗi xảy ra sau khi Visit/Prescription đã tạo trong transaction.
  evidence: Transaction boundary và các failure path trước create đã được kiểm; test harness hiện chưa có cách ép lỗi late audit một cách ổn định mà không mở rộng scope test infrastructure.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-ghi-noi-dung-kham-va-toa-thuoc-nhap.md`
  summary: Triển khai editor dòng toa thuốc trong popup lượt khám, gồm medicine lookup, số lượng, liều dùng, đơn giá snapshot và tạm tính.
  evidence: Slice hiện tại theo quyết định chủ phòng khám chỉ làm form lâm sàng và phí dịch vụ; Prescription total giữ 0 VND cho đến khi slice toa thuốc được triển khai.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-ghi-noi-dung-kham-va-toa-thuoc-nhap.md`
  summary: Bổ sung fault-injection integration test cho rollback khi lỗi xảy ra sau lúc Visit, Prescription và audit đang được ghi trong transaction.
  evidence: Repository đã bao transaction boundary; test suite hiện chứng minh validation/status failure không ghi dở dữ liệu nhưng chưa có harness ép lỗi late audit ổn định.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-ghi-noi-dung-kham-va-toa-thuoc-nhap.md`
  summary: Bổ sung browser/component test cho flow `/visits` tạo, chỉnh sửa và xem chi tiết nội dung khám.
  evidence: Integration suite đã kiểm tra API contract và persistence; repository chưa có UI test harness để mount và drive `VisitsWorkspace`.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-patient-inline-dropdown.md`
  summary: Bổ sung browser/component test tự động cho combobox tìm bệnh nhân inline, keyboard navigation và light/dark rendering.
  evidence: Typecheck, lint, integration suite và production build đã pass; repository chưa có UI test harness trong npm test để kiểm chứng rendered interaction.

- source_spec: `_bmad-output/implementation-artifacts/spec-standardize-dashboard-and-clinic-section-ant-design.md`
  summary: Thay ngày Dashboard hardcode bằng ngày nghiệp vụ từ clinic clock phía backend.
  evidence: Dashboard đang hiển thị cố định 19/09/2026; cần xử lý đúng CLINIC_TIME_ZONE thay vì ngày client.
- source_spec: `_bmad-output/implementation-artifacts/spec-standardize-dashboard-and-clinic-section-ant-design.md`
  summary: Đồng bộ Ant Design ConfigProvider với theme sáng/tối của clinic shell.
  evidence: ConfigProvider hiện chỉ có theme tĩnh trong khi shell đổi data-theme; vấn đề ảnh hưởng toàn bộ component Ant.
- source_spec: `_bmad-output/implementation-artifacts/spec-standardize-dashboard-and-clinic-section-ant-design.md`
  summary: Sửa selector dark-mode của empty-workspace và audit các rule theme bị thiếu scope.
  evidence: Rule .empty-workspace trong khối dark hiện không có tiền tố data-theme nên áp nền tối cả light mode.
- source_spec: `_bmad-output/implementation-artifacts/spec-standardize-dashboard-and-clinic-section-ant-design.md`
  summary: Bổ sung regression UI cho flow đăng nhập, Dashboard, clinic route, đăng xuất và đăng nhập lại.
  evidence: Suite hiện tại không có coverage UI tương ứng; npm test còn bị chặn do Vitest không tìm thấy package vite.
- source_spec: `_bmad-output/implementation-artifacts/spec-dashboard-visual-polish.md`
  summary: Bổ sung UI regression cho Dashboard có session, redirect không session và nhãn ngày nghiệp vụ.
  evidence: Thay đổi thêm wiring server-to-client cho clinicDateLabel nhưng suite hiện chưa có Dashboard render harness.
- source_spec: `_bmad-output/implementation-artifacts/spec-dashboard-visual-polish.md`
  summary: Chụp và xác nhận Dashboard sau chỉnh sửa ở desktop, mobile, light và dark mode.
  evidence: Production build đạt nhưng Browser Antigravity không bridge sang phiên Codex nên chưa có visual verification sau thay đổi.
## Deferred from: code review of branch baby-mobile, uncommitted changes (2026-10-18)

- Quy tắc "giá bán không được thấp hơn giá mua" đã bỏ ở phiếu nhập (server `inventory-receipt-input.ts` + web `receipt-management.tsx`) nhưng còn ở danh mục thuốc (`medicine-command.ts`, `medicine-catalog.tsx`) và gợi ý OCR (`ocr-receipt-line.ts`). Cần chủ phòng khám quyết định bỏ ở đâu; hiện chưa có test nào cố định hành vi mới. Nên tách commit riêng cho phần server.
- `apps/mobile` chưa có test runner nào; logic thuần (`upcomingRevisits`, `inDateRange`, `buildBuckets`, `deltaLabel`, payload sửa bệnh nhân, `previewBlocked`) nên được tách ra và test bằng Vitest ở thư mục `tests/`.
- Danh sách bệnh nhân lọc giới tính/trạng thái ở phía máy trên các trang đã tải; bệnh nhân ở trang chưa tải không hiện khi lọc.
- Tải toàn bộ các trang cho bộ lọc (phiếu kho, tồn kho theo cảnh báo/vị trí, `listAllReceipts`, `loadMedicineInfo`) sẽ chậm khi dữ liệu lớn.
- `barcodeCache` (mã thuốc) không bao giờ làm mới/xóa khi đăng xuất; N+1 request ảnh và toa ở chi tiết bệnh nhân.
- Màu cứng (#DC2626, #16A34A, #D97706...) thay vì token theme; ShimmerText/typewriter chưa tôn trọng giảm chuyển động.
- Mã chưa dùng của lần làm biểu đồ Home: `line-chart.tsx`, `periods.ts`, `format.ts`, `listAllReceipts`, `Avatar soft` — xóa hoặc giữ có chủ đích.
- Ảnh minh hoạ `apps/mobile/assets/homecare/` lấy từ dự án homecare, cần xác nhận quyền sử dụng trước khi phát hành.
