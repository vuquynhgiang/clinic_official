# Mô hình dữ liệu

Nguồn chuẩn là [`prisma/schema.prisma`](../prisma/schema.prisma) và các migration trong [`prisma/migrations/`](../prisma/migrations/). Các CHECK constraint, trigger và dữ liệu seed **chỉ có trong migration SQL**, không thể hiện trong schema Prisma.

Quy ước chung:

- Khóa chính là UUID (`gen_random_uuid()` hoặc `@default(uuid())`).
- Cột thời điểm dùng `timestamptz(6)` (UTC). Cột ngày lịch dùng `date` (xem [development.md](development.md#ngày-giờ)).
- Tiền tệ là số nguyên VND (`Int`).
- Không xóa cứng dữ liệu nghiệp vụ. Thuốc và vị trí ngừng dùng bằng `active = false`; phiếu chuyển sang trạng thái `CANCELLED`/`CLOSED`.

## Tổng quan quan hệ

```text
doctor_accounts ─┬─< auth_sessions
                 ├─< audit_events
                 └─< inventory_alert_acknowledgements >─ lots

medicines ─┬─< medicine_specifications
           ├─< lots ─┬─< stock_by_location >─ locations
           │         └─< inventory_ledger    >─ locations
           ├─< inventory_receipt_lines >─ inventory_receipts >─ locations
           ├─< inventory_count_lines    >─ inventory_count_documents
           ├─< inventory_transfer_lines >─ inventory_transfer_documents
           ├─< inventory_dispatch_lines >─ inventory_dispatch_documents
           └─< prescription_lines >─ prescriptions ─ clinical_visits >─ patients

inventory_ledger >─ inventory_operation_requests   (chuyển/hủy/trả NCC/correction)
inventory_ledger >─ inventory_adjustment_requests  (điều chỉnh, kiểm kê)
```

## Xác thực và audit

| Bảng | Mục đích | Ghi chú |
|---|---|---|
| `doctor_accounts` | Tài khoản đăng nhập | `username` unique; `password_hash` dạng scrypt |
| `auth_sessions` | Phiên đăng nhập | Chỉ lưu `token_hash` (SHA-256); `expires_at` trượt 30 phút; `revoked_at` khi đăng xuất hoặc hết hạn |
| `audit_events` | Nhật ký thao tác | `action`, `object_type`, `object_id`, `metadata` JSON; `actor_id` là `SET NULL` khi xóa tài khoản |

## Danh mục thuốc

| Bảng | Mục đích | Ràng buộc đáng chú ý |
|---|---|---|
| `medicines` | Danh mục thuốc/vật tư | `barcode` unique; `unit_base` ∈ {Hộp, Cái, Vỉ}; `medicine_type` ∈ {Thuốc uống, Thuốc tiêm, Dụng cụ y tế}; giá và ngưỡng không âm; `conversion_unit >= 1`; đơn vị `Cái` bắt buộc `conversion_unit = 1` |
| `medicine_specifications` | Lịch sử quy cách theo thời gian (barcode, đơn vị, quy đổi) | `effective_to > effective_from`; tra barcode theo thời điểm hiệu lực |

`reorder_threshold > 0` bật cảnh báo tồn thấp cho thuốc đó.

## Kho, lô và tồn

| Bảng | Mục đích | Ràng buộc đáng chú ý |
|---|---|---|
| `locations` | Vị trí kệ/tầng | `code` unique; unique (`warehouse`, `shelf_code`, `level`); `level` từ 1 đến 4 |
| `lots` | Lô thuốc | Unique (`medicine_id`, `lot_number`, `expired_date`) với `NULLS NOT DISTINCT` (chặn trùng lô khi chưa có hạn dùng); unique (`id`, `medicine_id`) để làm composite FK; `expired_date >= first_received_date` |
| `stock_by_location` | **Số dư** theo (vị trí, thuốc, lô) | Unique bộ ba; `qty_on_hand >= 0`. Chỉ được cập nhật cùng transaction với ledger |
| `inventory_ledger` | **Sổ biến động tồn**, append-only | Xem bên dưới |
| `inventory_alert_acknowledgements` | Bác sĩ đánh dấu đã xem cảnh báo hạn dùng | Unique (`doctor_id`, `lot_id`, `severity`) |

Các bảng tham chiếu lô (`inventory_ledger`, `stock_by_location`, các bảng line) dùng **composite FK** `(lot_id, medicine_id) → lots(id, medicine_id)`, để database không cho ghép lô với thuốc sai.

### `inventory_ledger`

| Cột | Ý nghĩa |
|---|---|
| `type` | `NHAP`, `XUAT`, `DIEU_CHINH`, `CHUYEN_VI_TRI`, `HUY`, `TRA_NHA_CUNG_CAP` |
| `qty_delta` | Số lượng thay đổi theo đơn vị cơ sở, có dấu |
| `idempotency_key` (unique), `request_hash` | Chống ghi trùng khi retry |
| `performed_by` | Id bác sĩ (UUID dạng chuỗi). Endpoint legacy `/api/inventory/ledger` nhận giá trị do client gửi |
| `adjustment_id` / `operation_id` | Liên kết tới request đã sinh ra dòng ledger |
| `is_reversal` | Dòng đảo của correction |

Ràng buộc ở database:

- **Dấu của `qty_delta` theo loại:** `NHAP > 0`, `XUAT < 0`, `DIEU_CHINH` và `CHUYEN_VI_TRI` khác 0. `HUY`/`TRA_NHA_CUNG_CAP` phải âm, trừ khi là dòng đảo (`is_reversal = true`).
- **`inventory_ledger_adjustment_fields_check` và `inventory_ledger_operation_fields_check`:** bắt buộc có liên kết request và `reason` phù hợp với từng loại biến động.
- **Constraint trigger `inventory_operation_ledger_guard`:** loại biến động phải khớp `operation_type` của operation (ví dụ `HUY` chỉ thuộc `DISPOSE` hoặc `CORRECTION`).
- **Trigger `inventory_ledger_append_only_guard`:** chặn mọi `UPDATE`/`DELETE`, báo lỗi `restrict_violation`. Trigger không chặn `TRUNCATE`; test dùng `TRUNCATE` để reset.

## Phiếu kho

| Bảng | Mã | Trạng thái |
|---|---|---|
| `inventory_receipts` + `inventory_receipt_lines` | `NKddMMyy-NNN` | `DRAFT` → `CONFIRMED` (ghi ledger nhập) hoặc `CLOSED` (đóng, không nhập); `CONFIRMED` → `CANCELLED` khi hủy sau xác nhận (D59) |
| `inventory_count_documents` + `inventory_count_lines` | `KKddMMyy-NNN` | `DRAFT` → `CONFIRMED` hoặc `CANCELLED` |
| `inventory_transfer_documents` + `inventory_transfer_lines` | `CKddMMyy-NNN` | `DRAFT` → `CONFIRMED` hoặc `CANCELLED`; `CONFIRMED` → `CANCELLED` khi hủy sau xác nhận (D59) |
| `inventory_dispatch_documents` + `inventory_dispatch_lines` | `XKddMMyy-NNN` | `DRAFT` → `CONFIRMED` hoặc `CANCELLED`; `CONFIRMED` → `CANCELLED` khi hủy sau xác nhận (D59) |
| `inventory_document_code_sequences` | Số cuối đã cấp theo prefix (vd. `NK240926-`) | Không có |

Cột chung của phiếu kiểm kê/chuyển/xuất: `reason` (không rỗng), `create_idempotency_key` + `create_request_hash`, `confirm_idempotency_key` + `confirm_request_hash`, và `result` (JSON: `ledgerIds`, và `items` với phiếu kiểm kê). Phiếu chuyển và phiếu xuất còn có `operation_id` trỏ tới operation sinh ra khi xác nhận.

Phiếu nhập, chuyển, xuất có `void_reason`, `voided_at`, `voided_by`: chỉ có giá trị khi phiếu đã xác nhận rồi bị hủy (ADR D59 của EcosystemClinic). Phiếu nhập hủy bằng một `inventory_adjustment_requests` (`idempotency_key = receipt-void:<id>`) và các dòng `DIEU_CHINH` âm; phiếu chuyển, xuất hủy bằng operation `CORRECTION` không có replacement (`idempotency_key = void:<id>`). Phiếu xuất có thêm `supplier_id` (FK `suppliers`, D60) cho loại trả nhà cung cấp; `supplier_name` giữ tên đã ghi, phiếu cũ chỉ có tên.

Dòng phiếu nhập chỉ lưu đơn giá nhập (`purchase_price`, theo Cái); cột `sale_price` đã bỏ ở migration `20261108130000` vì giá bán thuộc danh mục thuốc, không phải thuộc tính của lần nhập. Trị giá dòng = số lượng × đơn giá, tính khi hiển thị, không lưu.

Phiếu nhập có `create_idempotency_key`/`create_request_hash` cho phép NULL, vì phiếu tạo trước migration `20260924000027` chưa có key. CHECK bắt buộc hai cột cùng NULL hoặc cùng có giá trị.

Ràng buộc line: số lượng > 0; mỗi phiếu không lặp dòng tồn (unique theo phiếu + vị trí + thuốc + lô); phiếu chuyển có nguồn ≠ đích; phiếu trả nhà cung cấp bắt buộc có `supplier_name`.

## Request nghiệp vụ kho

| Bảng | Mục đích |
|---|---|
| `inventory_adjustment_requests` | Một lần điều chỉnh tồn (qua xác nhận phiếu kiểm kê). `idempotency_key` unique; `result` lưu kết quả để replay |
| `inventory_operation_requests` | Một lần chuyển vị trí, hủy, trả nhà cung cấp hoặc correction. `corrects_operation_id` unique: mỗi operation chỉ được sửa sai một lần; `reason` không rỗng |

## Trợ lý AI

| Bảng | Nội dung |
|---|---|
| `assistant_uploads` | Ảnh chứng từ người dùng gửi cho trợ lý: `storage_key`, `proposal` (kết quả OCR, JSONB), `expires_at`. Xóa theo tài khoản (`ON DELETE CASCADE`) |
| `assistant_drafts` | Phiếu nháp do trợ lý đề xuất: `type` (`RECEIPT`/`DISPATCH`), `status`, `payload` và `warnings` (JSONB), `document_id`/`document_code` sau khi xác nhận, `confirm_idempotency_key` (unique), `expires_at`. Chưa ghi gì vào sổ kho cho tới khi xác nhận; xem [assistant.md](assistant.md) |
| `assistant_conversations` / `assistant_messages` | Lịch sử trò chuyện của từng bác sĩ (`title` lấy từ câu đầu, `updated_at` để sắp xếp). Tin nhắn lưu `role`, `text`, `cards` (JSONB, số liệu theo thời điểm hỏi), `error`, `attachments` (tên tệp). Chỉ để xem lại, không phải nguồn dữ liệu nghiệp vụ; xóa cuộc trò chuyện xóa luôn tin nhắn (cascade) |

Log thao tác của trợ lý nằm trong `audit_events` (`action` bắt đầu bằng `assistant.`), không có bảng riêng.

## Lâm sàng

| Bảng | Mục đích | Ghi chú |
|---|---|---|
| `patients` | Hồ sơ bệnh nhân | `patient_code` dạng `BNyyMMdd-NNN`; `phone_normalized` phục vụ tìm kiếm và phát hiện trùng; `birth_year` là dữ liệu legacy (UI không hiển thị); `active = false` là hồ sơ đã ngừng, kèm `inactive_reason`, `inactivated_at`, `inactivated_by` (D65) |
| `patient_code_sequences` | Số cuối đã cấp theo ngày | Khóa chính là `sequence_date` |
| `patient_create_requests` | Idempotency khi tạo hồ sơ | |
| `clinical_visits` | Lượt khám | `status` ∈ {DRAFT, CONFIRMED, CANCELLED}; `cancel_reason`/`cancelled_at`/`cancelled_by` chỉ có khi CANCELLED; `reopen_reason`/`reopened_at` là lần mở lại gần nhất; nội dung khám dạng text; `service_fee >= 0` và chia hết cho 1.000 |
| `visit_create_requests` | Idempotency khi tạo lượt khám | |
| `visit_body_sites` | Vị trí cơ thể đánh dấu trên lượt khám | Duy nhất `(visit_id, region_code, side)`; `side` ∈ {LEFT, RIGHT, NONE}; xóa theo lượt khám; `region_code` thuộc danh mục `src/shared/body-regions.ts` |
| `appointments` | Lịch hẹn khám | `appointment_code` dạng `LHddMMyy-NNN` theo ngày giờ phòng khám của `scheduled_at`; `scheduled_at` là `timestamptz` (UTC); `status` ∈ {BOOKED, ARRIVED, CANCELLED, NO_SHOW}; chỉ BOOKED sửa/hủy trực tiếp; `cancel_reason`/`cancelled_at` chỉ có khi CANCELLED; không ghi ledger/kho |
| `queue_tickets` | Số thứ tự phòng chờ theo ngày (`sort_status` + `sort_position`: thứ tự kéo thả của một cột, chỉ có hiệu lực khi chặng hiển thị còn đúng `sort_status`) | `UNIQUE(queue_date, number)`; mỗi ticket gắn đúng một `clinical_visits` DRAFT (1–1) và tối đa một lịch hẹn; `status` ∈ {WAITING, IN_PROGRESS, CANCELLED}. "Xong" **không lưu**, suy ra từ `Visit.status = CONFIRMED` để không đồng bộ song song với bước hoàn thành phiếu khám |
| `visit_payments` | Khoản thu tại quầy thu ngân của lượt khám (chỉ khi quy trình có chặng Thu ngân); một lượt khám có nhiều khoản (thu một phần, thu nợ), `receipt_code` = số phiếu thu `PTddMMyy-NNN` do backend cấp (trống ở ghi nợ 0 đồng và khoản thu cũ) | `kind` REGULAR (thu ngân) hoặc PARACLINICAL_PREPAY (thu trước cận lâm sàng khi phiếu còn nháp); `amount >= 0`; có tiền thì có `method`, 0 đồng thì không (`CHECK`); `idempotency_key` và `void_key` duy nhất; tổng khoản `PAID` không vượt phải thu (kiểm trong transaction, khóa dòng lượt khám); công nợ tính ra, không lưu; hủy thu chuyển `VOIDED` kèm lý do, không xóa dòng |
| `paraclinical_services` | Danh mục dịch vụ cận lâm sàng (chặng Cận lâm sàng) | `code` duy nhất, `price >= 0`; ngừng dùng bằng `active=false`, không xóa dịch vụ đã có chỉ định |
| `pharmacy_sales` | Phiếu bán thuốc tại quầy dược (mã `BT<ddMMyy>-<NNN>`, hình thức thanh toán, người bán, ACTIVE/VOID, lý do hủy) | `status` ACTIVE/VOID; `idempotency_key` UNIQUE; FK `prescription_id` RESTRICT |
| `pharmacy_sale_lines` | Dòng phiếu bán: dòng toa, số lượng (> 0), đơn giá chụp lại, `allocations` (lô/vị trí đã xuất, nguồn hoàn kho khi hủy) | `quantity > 0`; cascade theo phiếu bán |
| `pharmacy_sale_sequences` | Bộ đếm mã phiếu bán theo ngày | PK `sequence_date` |
| `paraclinical_orders` | Chỉ định cận lâm sàng của lượt khám; tên và giá chụp lại lúc chỉ định, kết quả văn bản + tệp (`visit_attachments.order_id`) | `status` ORDERED/IN_PROGRESS/RESULTED/CANCELLED; RESULTED có `resulted_at` và `result_text`, CANCELLED có lý do (`CHECK`); `idempotency_key` duy nhất; còn dòng ORDERED/IN_PROGRESS thì không hoàn thành phiếu khám; `prepay_required` = tạo lúc cấu hình thu trước (phải thu đủ mới thực hiện được); `tenant_settings.paraclinical_pay_timing` ∈ {AT_END, BEFORE_PERFORMING} |
| `queue_number_sequences` | Số cuối đã cấp theo ngày | Khóa chính là `queue_date` (ngày giờ phòng khám); cấp số trong cùng transaction tạo ticket |
| `appointment_create_requests` | Idempotency khi tạo lịch hẹn | |
| `prescriptions` | Toa thuốc, 1–1 với lượt khám | Tạo cùng lúc với lượt khám (DRAFT); `total_amount` được tính lại mỗi khi dòng toa thay đổi |
| `prescription_lines` | Dòng toa thuốc (cột `billed_with_visit` ở `prescriptions`: toa theo quy trình cũ tính tiền cùng phiếu khám) | `quantity_base > 0`; snapshot đơn vị, quy đổi, đơn giá tại thời điểm kê; `notes` ghi chú tự do không bắt buộc |

## Migration

Migration đặt tên theo `YYYYMMDDNNNNNN_mo_ta`. Một số migration đáng chú ý:

| Migration | Nội dung |
|---|---|
| `20260918000000_init_inventory` | Ledger, stock, lot, location, medicine ban đầu |
| `20260920000016/17_operation_ledger_*` | Trigger kiểm tra loại biến động theo operation, ràng buộc dòng đảo |
| `20260920000019_inventory_documents` | Phiếu kiểm kê/chuyển kho/xuất kho |
| `20260924000026_inventory_ledger_append_only` | Trigger chặn UPDATE/DELETE ledger |
| `20260924000027_document_code_sequences` | Bảng sequence mã phiếu (seed từ mã hiện có) và idempotency cho phiếu nhập |

Hai migration `20260920000001_*` trùng timestamp; thứ tự chạy dựa trên phần tên phía sau. Không đổi tên migration đã deploy.

## report_definitions (báo cáo động đã lưu)

`id`, `name` (≤120), `dataset_key`, `dataset_version`, `definition` (jsonb: định nghĩa báo cáo, kiểm tra theo catalog khi lưu và khi chạy), `owner_id`, `shared`, `create_idempotency_key` (unique) + `create_request_hash`, `created_at`, `updated_at`. Chỉ đọc dữ liệu kho/lâm sàng, không ghi ledger. Xem `_bmad-output/planning-artifacts/bao-cao-dong.md`.

## report_dashboards và report_widgets (dashboard cá nhân của trang Báo cáo)

`report_dashboards`: `id`, `owner_id`, `name` (≤60), `position`, `date_preset` (mốc thời gian chung, null = không ghi đè), mốc tạo/sửa. `report_widgets`: `id`, `dashboard_id` (FK, xóa dashboard thì xóa thẻ), `type` (`report`|`text`), `ref` (`t:<khóa mẫu hệ thống>` hoặc `s:<id báo cáo đã lưu>`, không có FK vì mẫu nằm trong code; xóa báo cáo đã lưu thì xóa thẻ trỏ tới nó trong cùng transaction), `kind` (`auto|number|chart|table`), `title`/`body` (thẻ văn bản), bố cục `x`,`y`,`w`,`h` trên lưới 12 cột. Một báo cáo có thể xuất hiện nhiều thẻ. Chỉ chủ dashboard xem/sửa được.

## tenant_settings (cấu hình hệ thống)

Đúng một dòng (`id = 1`, có CHECK), chưa có dòng nghĩa là dùng mặc định (quy trình Express). `business_name` (≤200), `workflow_preset` (`FULL|LEAN|EXPRESS|CUSTOM`), `workflow_express`, `stages` (jsonb `{ RECEPTION, DOCTOR, PARACLINICAL, CASHIER, DISPENSING, SALES: boolean }`), `updated_by`. Loại hình, thuê bao và cờ gói **không** lưu ở đây: luôn đọc từ entitlement của Ecosystem. Giai đoạn 1 chỉ lưu cấu hình, chưa dùng để ẩn hiện chức năng.

## doctor_accounts.external_subject

Id nhân sự (`tenant_users`) bên EcosystemClinic mà tài khoản gắn với (unique, nullable). Chỉ để liên kết và khóa một chiều từ Ecosystem; **không** dùng để đăng nhập: mật khẩu và phiên vẫn hoàn toàn do TH Clinic quản lý (`AuthSession`).

## doctor_accounts.roles, is_owner, roles_synced_at

Vai trò hiệu lực (mảng mã vai trò Ecosystem, không gồm OWNER), cờ chủ phòng khám và thời điểm đồng bộ gần nhất. Tài khoản đã liên kết (`external_subject`): bản chụp từ Ecosystem, ghi đè mỗi lần đồng bộ; tài khoản chỉ ở TH Clinic: chủ chọn tay. Quyền được tính từ vai trò, **không** lưu. Migration đặt `is_owner = true` cho mọi tài khoản đang có để giữ hành vi toàn quyền cũ (xem rbac-spec.md).

## Chi nhánh, kho và cây kho (GPP)

- `branches` (chủ phòng khám tự khai báo trong TH Clinic, độc lập danh sách chi nhánh của quản trị hệ thống) → `warehouses` → `storage_nodes` (`kind` = `ZONE` | `AISLE` | `SHELF` | `LEVEL`, tự tham chiếu qua `parent_id`) → `locations` (vị trí/ô, lá của cây; `level_node_id` + `position_code` duy nhất trong tầng).
- `locations.warehouse`/`shelf_code`/`level` là bản chép tên kho, mã kệ, số tầng để màn tồn kho hiện có đọc nhanh; nguồn sự thật là cây. Vị trí cũ được migration gắn vào chi nhánh `CN-01`, khu `KV-01` (GENERAL), dãy `D1`, giữ nguyên id và mã nên ledger/tồn không đổi.
- `storage_nodes.zone_type` (chỉ khu vực): `GENERAL` (15-30°C), `COOL` (8-15°C), `COLD` (2-8°C), `QUARANTINE`, `RETURNED`, `RECALL`, `CONTROLLED`, `TOXIC`. Điều kiện bảo quản và quyền xuất bán suy ra từ loại khu ở `src/shared/storage-rules.ts`, không lưu cột riêng.
- `medicines.storage_condition` (`NORMAL`/`COOL`/`COLD`): điều kiện bảo quản theo nhãn thuốc.
- `storage_climate_logs`: nhật ký nhiệt độ, độ ẩm theo kho hoặc khu vực; đạt/không đạt suy ra lúc đọc (độ ẩm tối đa 75%).
- Quy tắc trong `postLedgerEntryInTransaction`: không XUAT từ khu `QUARANTINE`/`RETURNED`/`RECALL` (FEFO cũng loại các khu này); NHAP/CHUYEN_VI_TRI vào khu nhiệt độ chỉ nhận thuốc đúng điều kiện bảo quản (khu biệt trữ/trả về/thu hồi nhận mọi thuốc). Bước reverse/hoàn kho không qua hàm này nên không bị chặn.
- API (`org.view` đọc, `org.manage` ghi; nhật ký nhiệt độ cho cả `stock.view`/`stock.adjust`): `/api/settings/branches`, `/api/settings/warehouses`, `/api/settings/warehouses/:id` (cây), `.../nodes`, `.../nodes/:nodeId`, `.../positions/:positionId`, `.../climate`. UI: Cấu hình hệ thống → Tổ chức → tab Chi nhánh và Kho.

## Phân bổ vị trí của phiếu nhập

`inventory_receipts` không còn `location_id`. `inventory_receipt_line_allocations` (`line_id`, `location_id`, `quantity > 0`, unique theo `(line_id, location_id)`, xóa theo dòng) là nguồn sự thật về vị trí nhận hàng của từng dòng; xem `docs/inventory-flows.md`.

## Nhiều tenant trong một database (`tenant_id` + RLS)

Kế hoạch: `_bmad-output/planning-artifacts/gop-tenant-id-ke-hoach.md`. Hiện đang làm dở (bước 2 xong: lược đồ).

- Migration `20261210000000_tenant_id_columns` chạy ở **mọi** database. Nó thêm `tenant_id uuid NOT NULL DEFAULT app_tenant_default()` và chỉ mục `<bảng>_tenant_idx` cho mọi bảng, trừ 4 danh mục dùng chung (`provinces`, `wards`, `icd10_chapters`, `icd10_codes`). Database riêng của một tenant không đặt tenant nên mọi dòng mang tenant "nil" (`00000000-…`).
- Ràng buộc duy nhất trên giá trị nghiệp vụ (mã, tên, khóa idempotency…) thành duy nhất theo `(tenant_id, …)`; chỉ mục có cột uuid giữ nguyên. Khóa chính không phải uuid (bảng một dòng `id = 1`, bảng cấp mã theo ngày/tiền tố) thành `(tenant_id, …)`.
- RLS **không** nằm trong chuỗi migration: `prisma/tenancy/enable-rls.sql` chỉ áp cho database dùng chung (tạo vai trò `thclinic_app`, policy, `app_begin`, `provision_tenant`).
- Bảng mới: gọi `SELECT tenancy_adopt_table('ten_bang')` trong migration của bảng đó (và thêm `tenantId` + `@@index([tenantId], map: "<bảng>_tenant_idx")` vào model). Test `tests/tenancy` sẽ đỏ nếu quên.
- Prisma schema cố ý **lệch** DB ở chỉ mục duy nhất/khóa chính (schema vẫn `@unique` theo mã để `findUnique({ where: { code } })` giữ nguyên). Hệ quả: **không dùng `prisma migrate dev`** (nó đề nghị xóa các chỉ mục theo tenant); viết migration tay.
- `upsert` của Prisma sinh `ON CONFLICT (khóa)` nên hỏng với khóa theo tenant: dùng `upsertBy` (`src/server/shared/upsert.ts`) cho bảng có khóa theo tenant, `allocateDailySequence` cho bộ đếm theo ngày; SQL thô `ON CONFLICT` của bảng cấp mã phải ghi `("tenant_id", khóa)`.

### Cấu hình và trạng thái theo tenant (bước 3)

- Bảng dùng chung `tenants` (không `tenant_id`, không RLS; ứng dụng chỉ đọc, chủ bảng cấp tenant mới): khóa dịch vụ Ecosystem mã hóa AES-256-GCM bằng `TENANT_CONFIG_KEY` (32 byte base64), `patient_api_url`, `assistant_enabled`, `storage_prefix`, `status`.
- Mã đọc cấu hình qua `tenantEnv()` (`src/server/tenancy/tenant-config.ts`), cùng hình dạng `process.env`. Có cấu hình tenant thì khóa dịch vụ Ecosystem **chỉ** lấy từ đó (không rơi về khóa chung); không có (database riêng) thì đọc `process.env` như cũ. Điểm vào của một yêu cầu ở database dùng chung: `withTenant(tenantId, fn)`.
- Bộ nhớ đệm trong tiến trình phải khóa theo tenant (`currentTenantId() ?? "default"`): client entitlement, quyền vai trò, giãn cách tự đồng bộ app bệnh nhân, giới hạn đăng nhập.
- Kho tệp: khóa logic trong DB không đổi, đường vật lý có tiền tố `storage_prefix` (`PrefixedFileStorage` trong `src/server/storage/index.ts`).

### Định tuyến theo tên miền (bước 5)

- Bảng dùng chung `tenant_domains(host, owner_tenant_id)`: mỗi tên miền thuộc đúng một tenant, viết thường, duy nhất toàn hệ thống; một tenant có thể có nhiều tên miền (subdomain mặc định + tên miền riêng). Cột chủ sở hữu cố ý không tên `tenant_id` (tên đó dành cho bảng có RLS).
- Danh mục tham chiếu dùng chung `provinces`, `wards`, `icd10_chapters`, `icd10_codes`: vai trò ứng dụng chỉ được ĐỌC (thu hồi INSERT/UPDATE/DELETE/TRUNCATE trong `prisma/tenancy/enable-rls.sql`; `npm run tenancy:audit` báo lỗi nếu bị cấp lại). Nếu không, một phòng khám nhập hay sửa danh mục sẽ đổi dữ liệu của mọi phòng khám. Ở database dùng chung, màn "Nhập file CSV" mã bệnh của phòng khám bị ẩn và API trả `403 PLATFORM_MANAGED`; quản trị nền tảng nạp bằng `TARGET_ADMIN_DATABASE_URL=... node scripts/tenancy/icd10-import.mjs --file <csv>` (cùng logic đọc file `src/shared/icd10-csv.ts`). Database riêng giữ nguyên: phòng khám tự nhập.
- Mã thuốc nội bộ `medicines.code` (`T00001`, `T00002`...): duy nhất theo `(tenant_id, code)` (hai phòng khám có thể cùng có `T00001`), cấp bởi trigger `medicines_assign_code` khi INSERT không kèm mã (bộ đếm `medicine_code_counters`, một dòng mỗi tenant, bỏ qua mã đã bị chiếm), mã gửi kèm (vd nhập Excel giữ mã cũ từ AppSheet) thì giữ nguyên, viết hoa. Không sửa được (trigger `medicines_code_immutable`). Tách khỏi `barcode` (không bắt buộc, đổi theo bao bì, lịch sử ở `medicine_specifications`). Tìm thuốc theo tên, đầu mã hoặc đúng barcode.
- Thêm hàng loạt từ danh mục quốc gia (`POST /api/medicines/bulk`, nút "Thêm từ danh mục quốc gia" ở Danh mục thuốc): chọn nhiều thuốc chuẩn rồi hoàn thiện trong ma trận (đơn vị, quy đổi và đơn vị kê đơn gợi ý từ quy cách; không nhập giá: giá mua, giá bán lưu 0, cập nhật sau). Tất cả hoặc không gì cả trong một transaction, lỗi trả theo dòng (`error.rows`); không thêm trùng thuốc chuẩn hoặc số đăng ký đã có (kể cả thuốc đã ngừng). Idempotency qua `medicine_bulk_requests` (khóa + hash nội dung).
- Danh mục thuốc dùng chung `national_drugs` (+ con trỏ `national_drug_sync_state`): bản sao chỉ đọc của danh mục thuốc Cục QLD do quản trị nền tảng nạp ở Ecosystem (`/admin/drug-import`). Kéo về bằng `TARGET_ADMIN_DATABASE_URL=... ECOSYSTEM_URL=... ECOSYSTEM_CATALOG_KEY=<khóa dịch vụ> node scripts/tenancy/national-drugs-sync.mjs` (theo trang + con trỏ, mỗi trang một giao dịch; khóa tư vấn chặn hai lần chạy chồng; chạy cho từng database, cả database riêng). Database dùng chung còn có nút **"Đồng bộ ngay"** ở Super Admin (danh sách danh mục thuốc và sau khi nạp file): Ecosystem gọi `POST /national-drugs/sync` của dịch vụ cấp phát, dịch vụ này kéo về bằng chính `PROVISION_TOKEN` (cần `ECOSYSTEM_URL`); `GET /national-drugs/status` trả số thuốc, lần chạy và lỗi gần nhất. Vai trò ứng dụng chỉ đọc như các danh mục trên; `migrate-tenant` không chép hai bảng này (đích tự đồng bộ, id giống nhau vì cùng nguồn). Thuốc của phòng khám liên kết qua `medicines.national_drug_id` (không khóa ngoại, kiểm tra tồn tại khi ghi); thông tin tham khảo (công ty, quy cách, hạn SĐK) đọc qua liên kết, không chép vào `medicines`. Nhập danh mục thuốc bằng file tự liên kết khi số đăng ký khớp.
- `src/proxy.ts` (chỉ khi `TENANCY_MODE=shared`): `Host` -> tenant (host lạ hoặc tenant tạm ngưng: 404), nạp cấu hình tenant, gắn header `x-tenant-ctx` = `<tenantId>.<HMAC>` (bí mật `TENANT_HEADER_SECRET` hoặc suy từ `TENANT_CONFIG_KEY`); header client tự gửi luôn bị xóa. Route `/api/auth/*` cũng qua proxy để xác định tenant nhưng không chạy logic phiên/chế độ chỉ xem.
- Route handler và trang của Next không thừa hưởng ngữ cảnh AsyncLocalStorage của proxy, nên `currentTenantId()` đọc header đã ký từ kho request của Next (API nội bộ `next/dist/server/app-render/work-unit-async-storage.external`, xem chú thích trong `tenant-context.ts`). Nâng cấp Next phải chạy lại kiểm tra thật (`next dev` với hai tên miền) vì hỏng sẽ báo "ngoài ngữ cảnh tenant", không đọc nhầm dữ liệu.
- Đăng nhập: gõ `tên`, `tên@slug` (dạng hiển thị mặc định, slug là nhãn đầu của tên miền, ví dụ `bs@pk-a` ở `pk-a.thclinic.vn`) hoặc `tên@tên-miền-đầy-đủ` (web và mobile); slug hay tên miền của tenant khác không khớp tài khoản nào. DB lưu phần `tên`, duy nhất theo tenant. App mobile suy máy chủ từ phần sau `@`: tên miền đầy đủ thành `https://<tên-miền>`, slug thành `https://<slug>.<EXPO_PUBLIC_TENANT_BASE_DOMAIN>` (đổi scheme bằng `EXPO_PUBLIC_TENANT_SCHEME`), lưu lại và khôi phục khi mở app; tên không có `@` dùng `EXPO_PUBLIC_API_URL`.
- Cookie phiên là host-only (không đặt `Domain`) nên mỗi tên miền tự cô lập phiên.

### Chuyển một tenant vào database dùng chung (bước 6)

Công cụ: `scripts/tenancy/migrate-tenant.mjs` (xem phần đầu file). Quy trình cho mỗi tenant:

1. **Diễn tập trên bản sao** (`--dry-run`, luôn ROLLBACK): chạy với `SOURCE_DATABASE_URL` trỏ bản sao của database nguồn, đích là database dùng chung đã `migrate deploy` + `prisma/tenancy/enable-rls.sql`. Đọc báo cáo: số dòng + checksum nội dung từng bảng, khóa ngoại, bất biến sổ cái = tồn kho, bộ đếm cấp mã, kho tệp.
2. **Khung giờ dừng**: tạm dừng ghi ở hệ thống cũ (nguồn chỉ được đọc, snapshot REPEATABLE READ), chạy thật. Toàn bộ nạp + đối chiếu nằm trong một transaction: lệch thì không để lại gì.
3. **Kho tệp cục bộ**: `--files-src <kho cũ> --files-dst <FILE_STORAGE_ROOT của hệ thống dùng chung>`; tệp sang `<đích>/<tenantId>/...`, khóa logic trong DB không đổi. R2 phải sao chép thủ công sang tiền tố `<tenantId>/` rồi đối chiếu số tệp.
4. **Khóa dịch vụ Ecosystem**: `--service-key-env TEN_BIEN` (cần `TENANT_CONFIG_KEY`); lưu mã hóa trong `tenants`. Chưa đặt thì tính năng nối Ecosystem của tenant tắt.
5. Không chép `auth_sessions` (mọi người đăng nhập lại trên tên miền mới). Bảng dùng chung (tỉnh, phường, ICD-10) chỉ chép khi bảng đích trống.
6. **Quay lại**: giữ database cũ nguyên vẹn (chỉ đọc) cho tới khi nghiệm thu; chưa đổi DNS/tên miền thì chưa có gì thay đổi với người dùng. Muốn nạp lại: xóa dữ liệu tenant ở đích (tenant_id) rồi chạy lại; sổ cái chặn DELETE nên cần quyền quản trị với `session_replication_role = replica`.

### Vận hành database dùng chung (bước 7)

- **Rà soát an toàn**: `TARGET_ADMIN_DATABASE_URL=... npm run tenancy:audit` (chỉ đọc, thoát mã 1 nếu có lỗi). Kiểm tra vai trò ứng dụng (không superuser/BYPASSRLS/chủ bảng, không TRUNCATE/TRIGGER/REFERENCES, không tạo đối tượng, bảng `tenants`/`tenant_domains` chỉ đọc, không gọi `provision_tenant`), mọi bảng tenant có RLS + FORCE + policy `tenant_isolation` + `tenant_id NOT NULL DEFAULT app_tenant_default()`, trigger sổ cái chặn UPDATE/DELETE, bất biến sổ cái = tồn kho trên **mọi** tenant, không khóa ngoại nào trỏ chéo tenant. Chạy sau mỗi lần migrate/cấp tenant và định kỳ.
- **Vòng đời tenant**: `scripts/tenancy/tenant.mjs` với `provision` (tenant + tên miền + dữ liệu nạp sẵn + tài khoản chủ), `suspend`/`resume` (proxy trả 404 cho tên miền của tenant, dữ liệu giữ nguyên), `export` (NDJSON từng bảng + manifest số dòng/SHA-256, không có bí mật), `delete` (chỉ khi đang `SUSPENDED`, `--confirm` nhắc lại UUID, bản export phải còn khớp dữ liệu hiện tại; xóa trong một transaction kể cả sổ cái). Kho tệp không bị xóa tự động.
- **Giới hạn tốc độ**: proxy đếm API mỗi phút theo tenant (`TENANT_RATE_LIMIT_PER_MINUTE`, mặc định 3000, 0 = tắt), vượt thì 429 kèm `Retry-After` và log `tenant_rate_limited`. Đếm trong bộ nhớ từng instance.
- **Ranh giới tin cậy**: RLS chặn lỗi code và truy vấn thiếu điều kiện, KHÔNG chặn một ứng dụng bị chiếm quyền: ứng dụng tự chọn tenant qua `app_begin`, và đọc được cột khóa dịch vụ đã mã hóa của mọi tenant trong `tenants` (khóa giải mã nằm trong môi trường của chính ứng dụng). `provision_tenant` (SECURITY DEFINER) đã thu hồi khỏi ứng dụng vì là đường ghi chéo tenant.
- **Sao lưu**: một database nên sao lưu/PITR toàn bộ; khôi phục từng tenant dùng bản export của tenant đó (hoặc khôi phục vào database tạm rồi `migrate-tenant.mjs`).

### Cấp phát tenant từ nền tảng (Ecosystem)

Ecosystem là nơi tạo phòng khám, gói cước và thư mời. Khi chủ phòng khám kích hoạt tài khoản (đặt mật khẩu) trên Ecosystem, Ecosystem gọi dịch vụ cấp phát của TH Clinic để tạo tenant, tên miền `<slug>.<TH_CLINIC_BASE_DOMAIN>` và tài khoản chủ `admin` (đăng nhập `admin@<slug>`); chủ vào địa chỉ đó đăng nhập bằng đúng mật khẩu vừa đặt.

- Dịch vụ: `node scripts/tenancy/provision-server.mjs`. **Chạy riêng**, ngoài tiến trình web, vì cần vai trò quản trị (ghi `tenants`/`tenant_domains`, gọi `provision_tenant`) mà vai trò ứng dụng cố ý không có. Biến môi trường: `TARGET_ADMIN_DATABASE_URL`, `PROVISION_TOKEN` (≥ 32 ký tự, trùng `TH_CLINIC_PROVISION_TOKEN` bên Ecosystem), `TENANT_CONFIG_KEY`, `PORT` (mặc định 4010). Nên đặt sau HTTPS và chỉ cho Ecosystem truy cập.
- `POST /national-drugs/sync`, `GET /national-drugs/status`: đồng bộ danh mục thuốc dùng chung theo nút của Super Admin (xem mục danh mục dùng chung ở trên).
- `POST /provision` (Bearer token): `{ tenantId, name, host, ownerUsername, ownerDisplayName?, ownerPasswordHash, serviceKey? }`. `tenantId` là id tenant bên Ecosystem. Idempotent: tenant đã có thì cập nhật tên, khóa dịch vụ, **mật khẩu chủ** và thu hồi phiên của chủ; tên miền thuộc tenant khác trả 409. `POST /status` `{ tenantId, status: ACTIVE|SUSPENDED }`; `GET /health`.
- Mật khẩu không đi qua mạng ở dạng rõ: Ecosystem băm sẵn theo định dạng scrypt của `src/server/auth/domain/password.ts` (`scrypt$16384$8$1$salt$key`). Dịch vụ từ chối băm sai định dạng và không ghi log nội dung yêu cầu.
- Khóa dịch vụ Ecosystem do Ecosystem sinh khi kích hoạt (chỉ lưu băm bên đó), gửi sang và được mã hóa trong `tenants` như mục trên.
- Đồng bộ trạng thái: Ecosystem gọi `POST /status` khi thuê bao đổi trạng thái (SUSPENDED/ARCHIVED → `SUSPENDED`; TRIAL/ACTIVE/GRACE_PERIOD → `ACTIVE`, tức thời gian ân hạn vẫn phục vụ), và đối soát lại sau job hằng ngày nếu lần đẩy trước lỗi. Tạm ngưng thì proxy trả 404 cho mọi tên miền của tenant, dữ liệu giữ nguyên.

