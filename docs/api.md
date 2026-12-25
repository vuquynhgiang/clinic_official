# API

Mọi endpoint nằm dưới `src/app/api/` (Next.js route handler, `runtime = "nodejs"`). Request và response đều là JSON, trừ báo cáo CSV.

## Quy ước chung

- **Xác thực:** cookie `thclinic_session`. Mọi endpoint, trừ `POST /api/auth/login`, trả `401 UNAUTHORIZED` nếu không có session hợp lệ.
- **Định dạng lỗi:**
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Thông điệp tiếng Việt cho người dùng" } }
  ```
- **Mã lỗi thường gặp:**

  | HTTP | `code` |
  |---|---|
  | 400 | `VALIDATION_ERROR` |
  | 401 | `UNAUTHORIZED`, `AUTH_ERROR` |
  | 403 | `FORBIDDEN`, `SUBSCRIPTION_READ_ONLY` (thuê bao SUSPENDED/ARCHIVED: mọi API ghi bị `proxy.ts` chặn, GET vẫn dùng được; `/api/auth/*` không bị chặn), `ERR_PLAN_UPGRADE_REQUIRED` (gói cước tắt cờ `ALLOW_ASSISTANT`: mọi `/api/assistant/*`, kể cả GET, bị `proxy.ts` chặn; cờ thiếu hoặc không lấy được trạng thái thì coi là bật) |
  | 404 | `NOT_FOUND` |
  | 409 | `CONFLICT`, `IDEMPOTENCY_CONFLICT`, `INSUFFICIENT_STOCK`, `STALE_STOCK`, `DUPLICATE_CANDIDATES`, `OPERATION_CONFLICT`, `DUPLICATE_BARCODE`, `INACTIVE_REFERENCE` |
  | 500 | `INTERNAL_ERROR` (log server chỉ ghi tên lỗi, không ghi dữ liệu) |

- **Idempotency:** xem [architecture.md](architecture.md#idempotency). Thao tác tạo mới trả `201`; khi replay cùng key và cùng payload, phần lớn endpoint trả `200` với kết quả cũ.
- **Ngày lịch:** chuỗi `YYYY-MM-DD`. Thời điểm là ISO 8601 UTC.
- **Chặn production:** các endpoint đánh dấu 🔒 trả `500` khi `NODE_ENV=production`, vì AppSheet vẫn là source of truth.

## Xác thực

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/auth/login` | `{ username, password }` → đặt cookie session, trả `{ doctor: { displayName } }` |
| GET | `/api/auth/sso/start` | Đăng nhập một lần (SSO): đặt cookie `thclinic_sso_state` (HttpOnly, 5 phút), chuyển sang `<ECOSYSTEM_PORTAL_URL>/sso/authorize?tenant_id&redirect_uri&state` |
| GET | `/api/auth/sso/callback` | `?code&state` từ Ecosystem: so `state` với cookie, đổi mã qua `POST <ECOSYSTEM_URL>/sso/token` (header `x-service-key`), tìm tài khoản theo `external_subject` (chưa có thì tạo, tính hạn ngạch `max_users`, không có mật khẩu cục bộ dùng được; đã khóa thì từ chối), tạo session như đăng nhập thường rồi chuyển về `/`. Lỗi chuyển về `/login?sso_error=state\|denied\|locked\|quota\|unavailable\|not_configured`. Thiết kế: `_bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md` |
| POST | `/api/auth/mobile/sso` | App mobile: `{ code, codeVerifier }` (mã lấy từ Ecosystem `POST /sso/authorize` kèm `code_challenge` S256). Đổi mã như bản web (cùng `redirect_uri` của phòng khám, kèm PKCE), trả `{ accessToken, refreshToken, expiresIn, user }` như `/api/auth/mobile/login`. Gói không có `ALLOW_MOBILE`: 403; lỗi SSO: `SSO_DENIED\|SSO_LOCKED\|SSO_QUOTA` (401), `SSO_UNAVAILABLE` (503) |
| POST | `/api/auth/logout` | Thu hồi session, xóa cookie, redirect `/login` |
| GET | `/api/auth/session` | `{ authenticated, doctor }` |
| POST | `/api/auth/change-password` | `{ currentPassword, newPassword }` (tối thiểu 12 ký tự); thu hồi các session khác |

## Danh mục thuốc

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/medicines` | Query: `search`, `active` (`active`/`inactive`/`all`), `page`, `pageSize` (≤ 100) |
| POST | `/api/medicines` | Tạo thuốc |
| PATCH | `/api/medicines` | `{ id, ...fields }` để cập nhật; `{ id, active: false }` để ngừng sử dụng |
| GET | `/api/medicines/lookup?barcode=` | Tra thuốc theo barcode của quy cách đang hiệu lực |
| GET | `/api/medicines/specifications?medicineId=` | Lịch sử quy cách |
| POST | `/api/medicines/specifications` | Thêm quy cách (barcode, đơn vị, quy đổi, thời gian hiệu lực) |

## Kho: vị trí và lô

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/locations` | Danh sách vị trí |
| POST | `/api/inventory/locations` | `{ action: "initialize" }`: tạo hoặc kích hoạt 4 tầng `KHO-01-KE-A-T01..04` |
| PATCH | `/api/inventory/locations` | `{ id, active: false }`: ngừng vị trí; báo `CONFLICT` nếu vị trí còn tồn |
| GET | `/api/inventory/lots?medicineId=` | Danh sách lô, sắp theo hạn dùng |
| POST | `/api/inventory/lots` | Tạo lô `{ medicineId, lotNumber, expiredDate, firstReceivedDate? }` |

## Kho: tồn, thẻ kho, cảnh báo, báo cáo

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/stock` | `view` (`location`/`product`), `medicineId`, `lotId`, `locationId`, `search`, `page`, `pageSize` |
| GET | `/api/inventory/stock/card` | Thẻ kho: `medicineId` (bắt buộc), `lotId` + `locationId` (đi cùng nhau), phân trang |
| GET | `/api/inventory/alerts` | Cảnh báo hạn dùng và tồn thấp |
| POST | `/api/inventory/alerts` | `{ lotId, severity }`: đánh dấu đã xem |
| GET | `/api/inventory/reports/stock` | Báo cáo tồn; thêm `format=csv` để xuất CSV |

## Báo cáo động (engine) — chỉ đọc

Đặc tả: `_bmad-output/planning-artifacts/bao-cao-dong.md`. Mọi route cần đăng nhập và quyền (`src/server/reports/application/permissions.ts`; hiện cho mọi tài khoản đã đăng nhập, chờ RBAC).

- `GET /api/reports/datasets`: catalog dataset (trường, kiểu, lọc/sắp xếp/nhóm/tổng hợp được) mà người dùng được dùng.
- Dataset hiện có: Kho (`stock_by_location`, `inventory_ledger`, `inventory_documents`, `medicine_stock`; quyền `dataset.inventory`) và lâm sàng (quyền `dataset.clinical`): `patients` (mỗi bệnh nhân một dòng; tuổi tính theo ngày sinh hoặc năm sinh; số lượt khám và lần khám gần nhất chỉ tính phiếu Hoàn thành) và `visits` (mỗi phiếu khám một dòng; Tổng tiền = phí dịch vụ + tiền toa đọc từ `prescriptions.total_amount`; doanh thu = lọc `status = CONFIRMED`, phiếu nháp và đã hủy không phải doanh thu). Chưa có giá vốn hay lợi nhuận.
- `POST /api/reports/run`: body `{ definition, page?, pageSize? }` (pageSize tối đa 100). `definition` gồm `dataset`, `columns`, `dateFilter` (`field` + `preset` hoặc `from`/`to`), `filters` (`match: all|any`, `rules[{field, op, value}]`), `groupBy`, `orderBy`, `summaries[{field, fn}]`. Có `groupBy` thì kết quả là các nhóm kèm `count` và các tổng hợp (khóa `<trường>_<hàm>`); không có thì là bảng, kèm `totals` nếu có `summaries`. Trả `rows`, `columns`, `totalRows`, `page`, `totalPages`, `description` (mô tả dễ đọc, không lộ SQL). Định nghĩa sai trả 400; dataset lạ 404; quá 30.000 dòng trả 400 yêu cầu thu hẹp bộ lọc. Truy vấn chạy trong transaction chỉ đọc, timeout 15 giây.
- `chart` trong định nghĩa: `{ type: pie|bar|line, axis, value }` (cột nhãn và cột số có trong kết quả); kết quả trả thêm `chart.points` (tối đa 100 điểm đầu của toàn bộ kết quả, không theo trang).
- Trợ lý AI dùng cùng engine qua 2 tool chỉ đọc: `liet_ke_nguon_bao_cao` (catalog dataset/trường) và `chay_bao_cao_dong` (nhận `definition_json`, kiểm tra như `/api/reports/run`, trả thẻ `report` gồm con số/biểu đồ/bảng ≤10 dòng cho người dùng). Mô hình chỉ nhận mô tả và số dòng, không nhận dòng dữ liệu hay số tổng hợp. Lưu báo cáo / thêm vào dashboard do người dùng bấm nút trên thẻ (gọi API ở trên bằng phiên của họ), trợ lý không có tool ghi. Nút "Mở đầy đủ" mở `/reports?def=<base64url JSON>`; server kiểm tra lại khi chạy.
- Nhân viên (Cấu hình hệ thống > Nhân viên, `/settings/staff`; `/accounts` cũ chuyển hướng về đây): `GET /api/accounts` trả `{ accounts, unlinkedStaff, ecosystem: ok|disabled|unavailable, quota: { maxUsers, activeUsers } }`; khi kéo được nhân sự từ Ecosystem (`GET /entitlement/staff` của EcosystemClinic, xác thực bằng khóa dịch vụ) thì tài khoản gắn với nhân sự **đã bị khóa bên đó** tự bị khóa ở đây (thu hồi phiên, audit `account.lock_by_ecosystem`); việc này chỉ xảy ra khi có người mở màn Tài khoản. `POST /api/accounts` `{ username, displayName, password, externalSubject? }` (username 3–100 ký tự `a-z0-9._@-`, mật khẩu 12–128 ký tự; 409 trùng tên hoặc nhân sự đã có tài khoản; vượt hạn ngạch `max_users` của gói thì `403 ERR_PLAN_UPGRADE_REQUIRED`). `PATCH /api/accounts/:id` `{ active }` (không tự khóa mình, luôn còn một tài khoản hoạt động, khóa thì thu hồi mọi phiên, mở khóa cũng tính hạn ngạch). `POST /api/accounts/:id/reset-password` `{ password }` (thu hồi phiên của người bị đặt lại). Mỗi tài khoản có `roles` (mã vai trò Ecosystem) và `isOwner`: tài khoản đã liên kết lấy từ Ecosystem (ghi đè mỗi lần đồng bộ: mở màn Nhân viên, **đăng nhập** chờ tối đa 3 giây, **làm mới phiên** khi bản chụp cũ hơn 10 phút; lỗi thì dùng bản chụp); tài khoản chỉ ở TH Clinic do chủ chọn (`POST` nhận `roles`, `isOwner`; `PATCH /api/accounts/:id` `{ roles?, isOwner? }`, từ chối với tài khoản đã liên kết). Nhân sự bị khóa bên Ecosystem thì không đăng nhập hay gia hạn phiên được, trừ chủ đang hoạt động cuối cùng (chỉ audit `account.lock_by_ecosystem_skipped`). Luôn còn ít nhất một chủ đang hoạt động. Hạn ngạch chỉ đếm tài khoản đang hoạt động. Quyền theo vai trò (đã áp cho route `clinical/*`, `reminders/*`, `addresses/*`, `inventory/*`, `medicines/*`, `assistant/*` (`assistant.use` cộng quyền công cụ theo vai trò) và báo cáo/dashboard (`report.*`, `dataset.*`); giá nhập `purchasePrice` bị bỏ khỏi phản hồi khi thiếu `stock.cost.view`): module `src/server/authz/`, chế độ `RBAC_MODE=off|shadow|enforce` (mặc định `off`, chưa route nào áp quyền; xem rbac-spec.md). `GET /api/auth/session` trả thêm `doctor.roles`, `doctor.isOwner` và `rbac: { mode, enforced, permissions }`; thiếu quyền ở chế độ `enforce` sẽ là `403 FORBIDDEN`, gói chưa có tính năng là `403 ERR_PLAN_UPGRADE_REQUIRED`. Mọi thao tác ghi `audit_events` (`account.create|lock|unlock|reset_password`). Chưa có RBAC nên mọi tài khoản đều quản lý được.
- Cấu hình hệ thống (`/settings` có 4 tab là đường dẫn riêng: Thông tin doanh nghiệp kèm Quy trình khám, `/settings/branches`, `/settings/staff`, `/settings/roles`; Chi nhánh và Vai trò là bản chỉ xem lấy từ Ecosystem qua `GET /entitlement/branches` và `/entitlement/roles`, `GET /entitlement/staff` có thêm `branchIds`; TH Clinic chưa tách dữ liệu theo chi nhánh và chưa áp quyền theo vai trò): `GET /api/settings` trả `{ businessName, businessType, subscription, paraclinicalAvailable, workflow, updatedAt }` (`businessType`, `subscription` và cờ Cận lâm sàng đọc từ entitlement, không sửa được; `workflow` là `null` với nhà thuốc). `PUT /api/settings` `{ businessName?, workflow?: { preset: FULL|LEAN|EXPRESS } | { stages: {RECEPTION,DOCTOR,PARACLINICAL,CASHIER,DISPENSING,SALES}, express? } }`: không cả mẫu lẫn chặng; phòng khám bắt buộc chặng Khám và cấm Bán hàng; bật Cận lâm sàng khi gói chưa có cờ `ALLOW_SUBCLINICAL` trả `403 ERR_PLAN_UPGRADE_REQUIRED`. Đặt lại cùng nội dung không đổi gì và không ghi thêm audit; mỗi thay đổi ghi `audit_events` `settings.update` kèm giá trị trước và sau. Giai đoạn 1 chỉ lưu và hiển thị cấu hình, chưa ẩn hiện chức năng theo chặng. Chưa có RBAC nên mọi tài khoản đều là chủ phòng khám.
- Dashboard cá nhân (tab Tổng quan, riêng từng người): `GET /api/reports/dashboards` (kèm các thẻ đã gắn định nghĩa báo cáo; thẻ trỏ tới báo cáo không còn tồn tại hoặc hết quyền bị bỏ), `POST /api/reports/dashboards` `{ name, withDefaults? }` (tối đa 8), `PATCH|DELETE /api/reports/dashboards/:id` (`name`, `datePreset` = mốc thời gian chung ghi đè bộ lọc ngày của các thẻ báo cáo có lọc ngày, `null` để bỏ), `POST /api/reports/dashboards/:id/widgets` `{ type: "report"|"text", ref?, kind?, title?, body?, x?, y?, w?, h? }` (tối đa 24 thẻ; một báo cáo thêm được nhiều lần với kiểu khác nhau), `PATCH .../widgets` `{ items: [{ id, kind, x, y, w, h, title?, body? }] }` (lưu bố cục trong một transaction), `DELETE .../widgets/:widgetId`. `ref` là `t:<khóa mẫu hệ thống>` hoặc `s:<id báo cáo đã lưu>`; `kind` là `auto|number|chart|table`; lưới 12 cột. Xóa báo cáo đã lưu cũng xóa các thẻ trỏ tới nó. Mọi route ghi bị chặn khi thuê bao chỉ xem.
- Báo cáo đã lưu: `GET /api/reports/saved` (của mình + được chia sẻ mà có quyền dataset), `POST /api/reports/saved` `{ name, definition, shared? }` (Idempotency-Key; 201, replay 200, key trùng khác nội dung 409), `GET|PATCH|DELETE /api/reports/saved/:id`. Chỉ chủ (hoặc `report.manage`) sửa/xóa; chia sẻ cần `report.manage`. Mọi thay đổi ghi `audit_events` (`report.create|update|delete`). `POST /api/reports/run` vẫn dùng được khi thuê bao ở chế độ chỉ xem; các route lưu/sửa/xóa thì bị chặn.
- `GET /api/reports/values?dataset=&field=&q=`: tối đa 100 giá trị thật của trường có `lookup` để chọn trong bộ lọc.
- `POST /api/reports/run` với `format: "csv"` trả file CSV toàn bộ kết quả (tối đa 30.000 dòng): tiêu đề báo cáo, thời điểm tạo, điều kiện lọc dạng mô tả, nhãn tiếng Việt cho giá trị enum, chống chèn công thức.
- Dataset hiện có: `stock_by_location` (tồn theo vị trí; quy tắc `status` khớp báo cáo tồn `GET /api/inventory/reports/stock`), `inventory_ledger` (sổ kho, từng bút toán) và `inventory_documents` (phiếu nhập/kiểm kê/chuyển/xuất gộp ở mức phiếu, kèm số dòng và tổng số lượng).

## Trợ lý AI

Xem [assistant.md](assistant.md).

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/assistant/suggestions` | Gợi ý theo quyền, nhóm theo danh mục, tiêu đề có số liệu sống |
| POST | `/api/assistant/suggestions/{id}/run` | Chạy gợi ý `run`: gọi thẳng tool, không qua LLM. Body tùy chọn `{ conversationId?, title }` để lưu lượt chạy vào lịch sử. Trả `{ card, conversation }` |
| POST | `/api/assistant/uploads` | `multipart/form-data` trường `file` (ảnh JPEG, PNG, WebP, tối đa 8MB). Trả `{ id, fileName }` để gửi kèm chat qua `uploadIds` |
| GET, PATCH | `/api/assistant/drafts/{id}` | Xem hoặc sửa phiếu nháp: `{ header, lines[{ key, quantity, lotNumber, expiryDate, purchasePrice, medicineId, lotId, locationId }], removeKeys[] }` |
| POST | `/api/assistant/drafts/{id}/confirm` | 🔒 (ghi) Xác nhận nháp. Bắt buộc `Idempotency-Key`; `201` lần đầu, `200` khi gửi lặp cùng khóa |
| POST | `/api/assistant/drafts/{id}/cancel` | Hủy nháp |
| GET | `/api/assistant/pending-documents/{kind}/{id}` | Chi tiết phiếu kho đang chờ (`kind` = `receipt` \| `count` \| `transfer` \| `dispatch`): thông tin chung, dòng hàng kèm mã sản phẩm, tổng tiền phiếu nhập (chỉ khi có quyền xem giá vốn). Chỉ đọc |
| POST | `/api/assistant/pending-documents/{kind}/{id}/confirm` | 🔒 (ghi) Duyệt phiếu kho đang nháp ngay trong khung chat, qua đúng service nghiệp vụ hiện có. Bắt buộc `Idempotency-Key`; `201` lần đầu, `200` khi gửi lặp. Phiếu kiểm kê/chuyển/xuất bị chặn ở production như các endpoint phiếu kho |
| POST | `/api/assistant/chat` | Body `{ message, history[], uploadIds[], conversationId? }`. Không có `conversationId` thì tạo cuộc trò chuyện mới. Trả luồng SSE: `conversation` (id, tiêu đề; sự kiện đầu tiên), `tool_call`, `card`, `text`, `error`, `done`. `503` khi `ASSISTANT_ENABLED` chưa `true` hoặc thiếu khóa, `429` khi vượt giới hạn mỗi phút |
| GET | `/api/assistant/conversations` | Lịch sử trò chuyện của chính người dùng (tối đa 50, mới cập nhật nhất trước): `{ items[{ id, title, updatedAt }] }` |
| GET, DELETE | `/api/assistant/conversations/{id}` | Mở cuộc trò chuyện (`{ conversation: { id, title, messages[] } }`, thẻ phiếu nháp được làm mới theo trạng thái hiện tại) hoặc xóa (`204`). Cuộc của người khác trả `404` |

## Kho: phiếu nhập

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/receipts?date=` | Toàn bộ phiếu (chưa phân trang), kèm `nextReceiptCode` preview theo `date` |
| POST | `/api/inventory/receipts` | Tạo `DRAFT`. Header `Idempotency-Key` (tùy chọn). Body `{ receiptDate?, locationId, notes?, lines: [{ medicineId, lotNumber?, expiredDate, quantity, purchasePrice }] }` (đơn giá nhập theo Cái; trị giá dòng = quantity × purchasePrice, tính khi hiển thị; không có giá bán — giá bán thuộc danh mục thuốc) |
| PATCH | `/api/inventory/receipts/:id` | Sửa phiếu `DRAFT` |
| POST | `/api/inventory/receipts/:id/close` | `{ action: "CONFIRM" }` ghi nhập kho; `{ action: "CLOSE" }` đóng phiếu, không ghi tồn |

Mã lỗi riêng khi tạo phiếu nhập: `INVALID_LOCATION`, `INVALID_MEDICINE` (400).

## Kho: phiếu kiểm kê, chuyển kho, xuất kho 🔒 (ghi)

`{kind}` là `count`, `transfers` hoặc `dispatch`.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/inventory/{kind}` | `page`, `pageSize` (≤ 100), `search`, `date` (cho `nextCode`) |
| POST | `/api/inventory/{kind}` | Tạo `DRAFT`. Header `Idempotency-Key` (tùy chọn) |
| PATCH | `/api/inventory/{kind}/:id` | Sửa `DRAFT` |
| POST | `/api/inventory/{kind}/:id/cancel` | Hủy `DRAFT` |
| POST | `/api/inventory/{kind}/:id/confirm` | Xác nhận, ghi ledger. Bắt buộc `idempotencyKey` trong body hoặc header `Idempotency-Key` |

Body khi tạo hoặc sửa. Ngày có thể gửi bằng field chung `date` hoặc field riêng của từng loại:

```jsonc
// count
{ "countDate": "2026-09-25", "reason": "...", "lines": [{ "locationId", "medicineId", "lotId", "actualQty": 8 }] }
// transfers
{ "transferDate": "2026-09-25", "reason": "...", "lines": [{ "sourceLocationId", "destinationLocationId", "medicineId", "lotId", "quantity": 2 }] }
// dispatch
{ "dispatchDate": "2026-09-25", "dispatchType": "HUY" | "TRA_NHA_CUNG_CAP", "supplierName": "...", "reason": "...", "lines": [{ "locationId", "medicineId", "lotId", "quantity": 1 }] }
```

## Nhập file Excel/CSV

Code: `src/server/imports/`, giao diện `src/app/components/import-dialog.tsx` (bệnh nhân, danh mục thuốc) và `document-import-dialog.tsx` (phiếu kho). `kind` ∈ `patients` (quyền `patient.manage`), `medicines` (`catalog.manage` + `stock.cost.view`), `receipt` (`stock.receive`), `count`, `transfer`, `dispatch` (`stock.adjust`).

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/imports/:kind/template` | File mẫu .xlsx: sheet "Dữ liệu" (tiêu đề, cột bắt buộc có `*`, một dòng ví dụ) và "Hướng dẫn" |
| POST | `/api/imports/:kind/preview` | multipart `file` (.xlsx/.csv, ≤ 5 MB, ≤ 2.000 dòng). Đọc sheet đầu, khớp cột theo TÊN (không dấu, hoa thường, tên gọi khác). Trả `{ batchId, rows: [{ rowNumber, status: ok\|duplicate\|error, errors, values, summary, duplicates? }], counts, ignoredColumns }`. Không ghi gì |
| POST | `/api/imports/:kind/commit` | Chỉ `patients`, `medicines`: `{ batchId, rows: [{ rowNumber, values, action: create\|overwrite\|skip, targetId? }] }` → `{ results: [{ rowNumber, outcome: created\|updated\|skipped\|failed, message? }] }`. Mỗi dòng kiểm tra lại từ đầu (không tin dữ liệu gửi lên), độc lập với dòng khác; `create` dòng đang trùng bị từ chối; `overwrite` chỉ ghi vào bản ghi đang trùng, ô trống và cột vắng giữ nguyên dữ liệu cũ. Bệnh nhân tạo mới idempotent theo `batchId` + số dòng. Ghi audit `import.<kind>` |

- Trùng: bệnh nhân theo quy tắc của màn thêm bệnh nhân (giấy tờ định danh, hoặc số điện thoại / ngày sinh kèm họ tên); thuốc theo mã vạch đang hiệu lực hoặc tên (không dấu, hoa thường). Mặc định dòng trùng là Bỏ qua.
- Phiếu kho: một file là các dòng của MỘT phiếu. Xem trước đối chiếu thuốc (mã vạch hoặc tên), vị trí (mã), lô (số lô; trống thì chỉ tự chọn khi có đúng một lô còn hàng ở vị trí đó), báo vượt tồn (chuyển, xuất); `values.line` là đúng dạng dòng của API tạo phiếu. Giao diện tạo phiếu NHÁP qua `POST /api/inventory/receipts|count|transfers|dispatch` (giữ nguyên kiểm tra và sổ cái), người dùng xác nhận như phiếu tạo tay. Giá nhập trống chỉ lấy giá mua trong danh mục khi người dùng có `stock.cost.view`; không có thì là lỗi.

## Kho: ghi trực tiếp 🔒

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/inventory/ledger` | **Legacy, chỉ dùng khi dev.** Ghi một biến động `NHAP`/`XUAT`. **Không kiểm tra session**, và `performedBy` do client gửi |
| GET | `/api/inventory/operations` | Danh sách operation |
| POST | `/api/inventory/operations` | `TRANSFER`, `DISPOSE`, `SUPPLIER_RETURN`, `CORRECTION` (xem [inventory.md](inventory.md#operation-và-correction)) |

## Lâm sàng

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/clinical/patients` | `search`, `page`, `pageSize` |
| POST | `/api/clinical/patients` | Header `Idempotency-Key` (bắt buộc). Body có thể kèm `confirmDuplicate: true`. Trùng thì trả 409 `DUPLICATE_CANDIDATES` kèm `candidates` |
| GET / PATCH | `/api/clinical/patients/:id` | Xem / cập nhật hồ sơ |
| GET | `/api/clinical/visits` | `search`, `page`, `pageSize` (≤ 100) |
| POST | `/api/clinical/visits` | Header `Idempotency-Key` (bắt buộc). Tạo lượt khám `DRAFT` kèm toa rỗng |
| GET | `/api/reminders/revisits/upcoming` | `days` (1–90, mặc định 30). Lịch tái khám ghi trên phiếu khám có ngày hẹn từ hôm nay (giờ phòng khám, backend xác định) trong `days` ngày tới: bỏ phiếu đã hủy, bệnh nhân ngưng hoạt động, bệnh nhân đã quay lại khám sau ngày hẹn, và ngày đã có lịch hẹn (đã đặt/đã đến) thay thế. Dùng cho cột trái trang Lịch hẹn |
| GET | `/api/clinical/appointments` | `from`, `to` (ISO 8601 có múi giờ, `to > from`, tối đa 100 ngày), `patientId`, `status`; sắp theo giờ hẹn. Dùng cho giao diện lịch |
| POST | `/api/clinical/appointments` | Header `Idempotency-Key` (bắt buộc). Body `{ patientId, scheduledAt, durationMinutes?(5–480, mặc định 30), reason? }`. Trả `201 { item, overlaps[] }`; `overlaps` là cảnh báo (không chặn) khi cùng bệnh nhân còn lịch BOOKED chồng giờ. Chỉ đặt trong 2 năm tới |
| GET / PATCH | `/api/clinical/appointments/:id` | Xem / sửa lịch `BOOKED` (đổi giờ, thời lượng, lý do; thiếu field = giữ nguyên). Lịch đã hủy/đã đến trả `409` |
| POST | `/api/clinical/appointments/:id/arrive` | Bệnh nhân đến (chỉ lịch `BOOKED` của **hôm nay** theo giờ phòng khám): lịch → `ARRIVED`, cấp số thứ tự và sinh lượt khám `DRAFT` trong một giao dịch. `201` lần đầu; gọi lại (bấm hai lần, retry, đồng thời) trả `200` đúng số cũ. `409` nếu bệnh nhân đã có số đang chờ/đang khám hôm nay |
| POST | `/api/clinical/appointments/:id/no-show` | Đánh dấu vắng (`BOOKED` → `NO_SHOW`) |
| GET | `/api/clinical/queue` | Phòng chờ, `date` (YYYY-MM-DD, mặc định hôm nay do backend xác định), sắp theo số. `status` ∈ {WAITING, IN_PROGRESS, DONE, CANCELLED}; `DONE` suy ra từ lượt khám đã hoàn thành | Mỗi dòng có `createdAt`, `calledAt`, `completedAt` (giờ hoàn thành phiếu), `amountDue` và `payment` (khoản thu đang hiệu lực hoặc null). Phản hồi có `cashierEnabled`: khi quy trình bật chặng Thu ngân và không phải Express, phiếu đã hoàn thành chưa thu có `status` = `AWAITING_PAYMENT` thay vì `DONE`. Khi chặng Cận lâm sàng đang chạy (`paraclinicalEnabled: true`), thẻ đang khám còn chỉ định chưa có kết quả có `status` = `IN_PARACLINICAL`; mỗi dòng có `openOrders`, `resultedOrders`, `paraclinicalSince`. Có thêm `regularPaymentCount` (số khoản thu thường, không tính thu trước) và `prepayOutstanding`.
| POST | `/api/clinical/queue` | Lấy số cho bệnh nhân vãng lai. Header `Idempotency-Key` (bắt buộc), body `{ patientId }`; sinh lượt khám `DRAFT`. `409` nếu bệnh nhân đã có số đang hoạt động hôm nay |
| POST | `/api/clinical/queue/reorder` | Lưu thứ tự kéo thả của một cột phòng chờ (quyền `queue.manage`). Body `{ status: WAITING \| IN_PROGRESS \| IN_PARACLINICAL \| AWAITING_PAYMENT, ids: [...] }` theo thứ tự mới. Đặt thứ tự tuyệt đối nên gọi lại không đổi gì thêm (204). 409 khi có ticket không còn ở cột đó (phòng chờ vừa đổi). Không đổi số thứ tự của bệnh nhân; ticket có `position` (còn hiệu lực ở chặng hiện tại) xếp lên trước, chưa xếp thì theo số |
| POST | `/api/clinical/queue/:id/uncall` | Hoàn gọi số: đưa số đang khám về chờ khám (quyền `queue.manage`). Chỉ khi phiếu còn nháp và chưa có chỉ định cận lâm sàng nào; xóa mốc gọi và thứ tự kéo thả cũ; ghi audit `QUEUE_TICKET_UNCALLED` |
| POST | `/api/clinical/queue/:id/call` / `/cancel` | Gọi số (`WAITING` → `IN_PROGRESS`) / hủy số. Số đã xong hoặc đã hủy trả `409` |
| POST | `/api/clinical/appointments/:id/cancel` | Body `{ reason }` bắt buộc. Chỉ lịch `BOOKED`; hủy lần hai trả `409` |
| GET / PUT | `/api/clinical/visits/:id` | Xem / sửa lượt khám `DRAFT` (kèm `bodySites`) |
| GET | `/api/clinical/patients/:id/body-sites` | Lịch sử theo vị trí cơ thể của bệnh nhân; `excludeVisitId` (tùy chọn) bỏ một lượt khám |
| GET / POST | `/api/clinical/visits/:id/prescription` | Xem toa / thêm dòng `{ medicineId, quantityBase }` |
| PUT / DELETE | `/api/clinical/visits/:id/prescription/lines/:lineId` | Sửa / xóa dòng |
| POST | `/api/clinical/visits/:id/prescription/preview` | Đề xuất lô FEFO cho các dòng toa (không ghi) |
| POST | `/api/clinical/visits/:id/reopen` | Mở lại phiếu `CONFIRMED` để chỉnh sửa: hoàn kho bằng bút toán nhập mới, phiếu/toa về `DRAFT`. Header `Idempotency-Key` bắt buộc; body `{ reason }` bắt buộc |
| POST | `/api/clinical/visits/:id/payment` | Thu tiền tại quầy thu ngân (quyền `payment.collect`). Body `{ method?, amount?, leaveDebt?, note? }`, header `Idempotency-Key` bắt buộc. Bỏ `amount` thì thu đủ phần còn phải thu (backend tính = phí khám + tiền cận lâm sàng chưa hủy, cộng tiền toa chỉ với toa theo quy trình cũ; trừ đã thu). Thu thấp hơn ở lần đầu cần `leaveDebt: true` (ghi nợ phần còn lại); `amount: 0` là ghi nợ toàn bộ (cần `leaveDebt` và `note`, không có `method`); phiếu phải thu 0 đồng chỉ xác nhận `amount: 0`. Các lần thu nợ sau không vượt phần còn nợ. Chỉ phiếu `CONFIRMED`. Trả `{ item, summary: { due, paid, outstanding } }`; 201 khi tạo mới, 200 khi gọi lại cùng khóa, 400 sai số tiền, 409 khi đã thu đủ | **Thu trước cận lâm sàng:** khi cấu hình `BEFORE_PERFORMING` đang chạy (chặng Cận lâm sàng và Thu ngân cùng chạy), thu được cả trên phiếu `DRAFT`: luôn thu đủ phần cận lâm sàng còn thiếu của các chỉ định thu trước (không thu một phần, không ghi nợ), tạo khoản thu loại `PARACLINICAL_PREPAY`; chưa có chỉ định thu trước hoặc đã thu đủ thì 409.
| GET | `/api/clinical/visits/:id/payment` | Các khoản thu đang hiệu lực của lượt khám kèm `cashierEnabled` (có chặng Thu ngân riêng), `paymentEnabled` (thu được trên phiếu: chặng Thu ngân hoặc Express, D53), `due`, `paid`, `outstanding` (quyền `payment.collect` hoặc `payment.void`) |
| (đính kèm) | `POST /api/clinical/visits/:id/attachments` | Form-data nhận thêm `orderId` để gắn tệp vào một chỉ định cận lâm sàng (người có `paraclinical.perform`, chỉ khi chỉ định chưa hủy và phiếu còn nháp); không có `orderId` thì cần `visit.write` như trước. `GET` trả thêm `orderId` |
| POST | `/api/clinical/visits/:id/payment/void` | Hủy một khoản thu đang hiệu lực (quyền `payment.void`). Body `{ reason, paymentId? }`: lượt khám có nhiều khoản thu phải chỉ rõ `paymentId`; header `Idempotency-Key` bắt buộc. Dòng thu giữ lại ở `VOIDED`. Còn khoản thu hiệu lực thì `reopen` và `cancel` trả 409 |
| GET | `/api/clinical/debts` | Công nợ: lượt khám đã hoàn thành có khoản thu hiệu lực nhưng chưa thu đủ, cũ nhất trước (quyền `payment.collect`). Query `search`, `page`, `pageSize` (tối đa 100); trả `items`, `total`, `totalOutstanding` |
| GET | `/api/clinical/paraclinical/services` | Danh mục dịch vụ cận lâm sàng đang dùng (quyền `paraclinical.order`, `perform` hoặc `catalog`); `?all=1` gồm dịch vụ đã ngừng, chỉ có tác dụng với người có `paraclinical.catalog` |
| POST | `/api/clinical/paraclinical/services` | Thêm dịch vụ (quyền `paraclinical.catalog`). Body `{ code, name, price }`; mã viết hoa, không đổi sau khi tạo; 409 khi trùng mã hoặc chặng chưa chạy |
| PATCH | `/api/clinical/paraclinical/services/:id` | Sửa `name`, `price`, `active` (quyền `paraclinical.catalog`). Đổi giá không ảnh hưởng chỉ định đã có |
| GET | `/api/clinical/paraclinical/queue` | Màn làm việc của kỹ thuật viên: chỉ định đang chờ hoặc thực hiện của phiếu nháp, cũ trước, bỏ số đã hủy (quyền `paraclinical.perform`); `active: false` khi chặng chưa chạy | Mỗi dòng có `prepayOutstanding` (> 0 là chưa thu tiền nên chưa thực hiện được).
| GET | `/api/clinical/visits/:id/paraclinical-orders` | Chỉ định cận lâm sàng của lượt khám; `{ active, orders }`, `active: false` khi chặng chưa chạy (quyền `visit.view`) | Trả thêm `prepay: { required, paid, outstanding }` (tiền cận lâm sàng thu trước); mỗi chỉ định có `prepayRequired`.
| POST | `/api/clinical/visits/:id/paraclinical-orders` | Chỉ định một dịch vụ cho lượt khám nháp (quyền `paraclinical.order`). Body `{ serviceId }`, header `Idempotency-Key` bắt buộc; tên và giá chụp lại. 403 `ERR_PLAN_UPGRADE_REQUIRED` khi gói tắt `ALLOW_SUBCLINICAL`, 409 khi chặng chưa bật hoặc phiếu không còn nháp |
| POST | `/api/clinical/visits/:id/paraclinical-orders/:orderId/start` | Bắt đầu thực hiện (quyền `paraclinical.perform`); gọi lại khi đã bắt đầu trả nguyên |
| POST | `/api/clinical/visits/:id/paraclinical-orders/:orderId/result` | Ghi hoặc sửa kết quả khi phiếu còn nháp (quyền `paraclinical.perform`). Body `{ resultText }`; chưa bắt đầu thì tự ghi mốc bắt đầu |
| POST | `/api/clinical/visits/:id/paraclinical-orders/:orderId/cancel` | Hủy chỉ định chưa có kết quả (quyền `paraclinical.order`). Body `{ reason }` bắt buộc; hủy rồi trả nguyên |
| POST | `/api/clinical/visits/:id/cancel` | Hủy phiếu `CONFIRMED` và hoàn kho bằng bút toán nhập mới. Header `Idempotency-Key` bắt buộc; body `{ reason }` bắt buộc |
| GET | `/api/clinical/visits/:id/stock-deductions` | Các lô/vị trí đã xuất của phiếu (`{ items, restored }`) |
| POST | `/api/clinical/visits/:id/complete` | Hoàn thành phiếu: chốt `Visit`/toa, cấp mã đơn quốc gia; không trừ kho, không tính tiền thuốc. Header `Idempotency-Key` bắt buộc. |

## Quầy dược (`pharmacy.dispense`)

| Method | Path | Mô tả |
| --- | --- | --- |
| GET | `/api/pharmacy/queue` | Phiếu khám đã hoàn thành còn thuốc chưa bán, `search` theo tên/mã bệnh nhân/mã phiếu khám |
| GET | `/api/pharmacy/visits/:id` | Toa của phiếu: đã kê, đã bán, còn lại từng dòng và lịch sử phiếu bán |
| POST | `/api/pharmacy/preview` | Xem trước phân bổ FEFO, thành tiền, thiếu tồn cho `{ visitId, items: [{ prescriptionLineId, quantity }] }` |
| GET | `/api/pharmacy/sales` | Lịch sử phiếu bán thuốc, `search`, `date` (YYYY-MM-DD) |
| POST | `/api/pharmacy/sales` | Bán thuốc: `{ visitId, items, paymentMethod: CASH|TRANSFER|CARD }`, header `Idempotency-Key` bắt buộc; xuất kho FEFO và ghi thanh toán một transaction |
| POST | `/api/pharmacy/sales/:id/void` | Hủy phiếu bán `{ reason }`: hoàn kho bằng bút toán nhập mới. Cần quyền riêng `pharmacy.void` (D51), mặc định chỉ Quản lý |
