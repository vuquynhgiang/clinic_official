---
title: 'Spec RBAC (phân quyền theo vai trò) cho TH Clinic'
type: 'planning'
created: '2026-11-10'
status: 'đã chốt các quyết định ở mục 11 (2026-11-10, theo đề xuất); đang triển khai từ R1'
related: 'ecosystem-integration-giai-doan-1.md, ecosystem-spike-t6-tai-khoan.md'
---

# Spec RBAC cho TH Clinic

## 1. Mục tiêu và phạm vi

Mỗi tài khoản chỉ làm được những việc đúng vai trò của mình (lễ tân không xem kho, thủ kho không xem bệnh án, bác sĩ không sửa cấu hình...), kiểm tra **ở backend** cho mọi API, trang và công cụ của Trợ lý AI; giao diện chỉ ẩn bớt cho gọn.

**Trong phạm vi:** danh mục quyền của TH Clinic, ma trận vai trò → quyền, nguồn và cách đồng bộ vai trò từ Ecosystem, điểm áp quyền ở backend/UI/Trợ lý/báo cáo/mobile, lộ trình chuyển đổi không làm gián đoạn phòng khám, kiểm thử.

**Ngoài phạm vi (giai đoạn này):** phân quyền theo **chi nhánh** (TH Clinic chưa có thực thể chi nhánh, chỉ để chỗ móc ở mục 9); vai trò tùy biến do phòng khám tự tạo (ma trận nằm trong code, quyết định D26 của Ecosystem); phân tách nhiệm vụ "người tạo không được tự duyệt" (mục 11, câu hỏi mở); SSO (T6 phương án C).

## 2. Hiện trạng (đã đọc code)

- Xác thực: `getCurrentDoctor()` trả `{ id, username, displayName }`. **Mọi tài khoản đăng nhập được là chủ phòng khám**, không có khái niệm vai trò hay quyền ở mức tài khoản.
- Đã có ba chỗ "mầm" quyền, mỗi chỗ một kiểu:
  1. **Trợ lý AI:** `ASSISTANT_PERMISSIONS` (`stock.read`, `stock.cost.read`, `report.read`, `receipt.draft.create`, `issue.draft.create`, `draft.confirm`, `document.confirm`) cấp cho mọi tài khoản; mỗi công cụ tự kiểm tra trước khi chạy.
  2. **Báo cáo động:** `report.view/create/manage`, `dataset.inventory`, `dataset.clinical` qua một điểm duy nhất `requirePermission` + `setPermissionResolver` (mặc định cho qua).
  3. **Cờ gói cước:** `ALLOW_ASSISTANT` chặn ở `proxy.ts`; chế độ chỉ xem theo thuê bao.
- Khoảng **130 route API** (clinical 36, inventory 36, assistant 11, reports 11, medicines 8, auth 9, còn lại là settings, accounts, reminders, addresses, health) và các trang `(clinic)/*` chỉ kiểm tra "đã đăng nhập".
- Ecosystem có sẵn: 8 vai trò (`OWNER, MANAGER, RECEPTIONIST, DOCTOR, TECHNICIAN, CASHIER, PHARMACIST, STOREKEEPER`), ma trận vai trò → 18 quyền riêng của nó, quyền cơ bản `subscription.view`, `org.view`, và quy tắc "quyền hiệu lực = quyền của vai trò **giao** cờ gói" (Invariant 2). Chủ phòng khám (`is_owner`) luôn có mọi quyền.
- TH Clinic đã đọc được vai trò và chi nhánh của nhân sự qua `GET /entitlement/staff` (T6) và liên kết bằng `doctor_accounts.external_subject`.

## 3. Nguyên tắc

1. **Backend là nơi quyết định.** UI ẩn/hiện chỉ là tiện lợi.
2. **Một điểm kiểm tra duy nhất** cho mọi đường vào (route, trang, công cụ AI, báo cáo), theo mẫu `requirePermission` của báo cáo.
3. **Từ chối mặc định:** route nào chưa khai báo quyền thì test thất bại (mục 10), không để lọt.
4. **Quyền hiệu lực = quyền theo vai trò ∩ cờ gói** (Invariant 2), tính khi xử lý request.
5. **Không tự khóa phòng khám:** không gọi được Ecosystem thì dùng bản vai trò đã lưu gần nhất, không hạ quyền đột ngột (cùng nguyên tắc entitlement).
6. **Không phá policy hiện có:** RBAC chỉ **thêm** kiểm tra, không đổi quy tắc ledger append-only, FEFO chỉ chạy khi hoàn thành phiếu khám, idempotency, `postLedgerEntryInTransaction`.

## 4. Danh mục quyền của TH Clinic

Đặt tên `<đối tượng>.<hành động>`, giữ nguyên các khóa báo cáo/trợ lý đã có để khỏi đổi tên.

| Nhóm | Quyền | Ý nghĩa |
|---|---|---|
| Bệnh nhân | `patient.view`, `patient.manage` | xem; tạo/sửa hồ sơ |
| Lịch hẹn, phòng chờ | `appointment.view`, `appointment.manage`, `queue.view`, `queue.manage` | xem; tạo/sửa/hủy/đánh dấu đến/vắng; cấp, gọi, hủy số |
| Khám bệnh | `visit.view`, `visit.write`, `visit.complete`, `visit.reopen` | xem phiếu; tạo/sửa phiếu nháp, kê toa, đính kèm; hoàn thành (chốt phiếu và toa; từ khi có Quầy dược không còn trừ kho); mở lại và hủy phiếu đã hoàn thành |
| Danh mục thuốc | `catalog.view`, `catalog.manage` | xem; thêm/sửa thuốc, ảnh, quy cách |
| Kho | `stock.view`, `stock.cost.view`, `stock.receive`, `stock.adjust` | xem tồn, thẻ kho, báo cáo tồn; **xem giá nhập/giá vốn**; tạo/duyệt/đóng phiếu nhập; kiểm kê, chuyển kho, xuất hủy/trả nhà cung cấp, correction |
| Báo cáo | `report.view`, `report.create`, `report.manage`, `dataset.inventory`, `dataset.clinical` | giữ nguyên nghĩa hiện có; `dataset.*` là quyền xem dữ liệu của dataset |
| Trợ lý AI | `assistant.use` | dùng khung chat (cộng với cờ gói `ALLOW_ASSISTANT`); công cụ bên trong còn bị chặn theo quyền nghiệp vụ tương ứng |
| Cấu hình | `org.view` (cơ bản), `org.manage`, `workflow.manage`, `staff.view`, `staff.manage`, `audit.view` | xem thông tin doanh nghiệp/chi nhánh/vai trò; sửa tên doanh nghiệp; sửa quy trình khám; xem danh sách nhân viên; tạo/khóa/đặt lại mật khẩu; xem nhật ký |
| Cơ bản | `subscription.view` | xem banner thuê bao (mọi nhân viên) |

Ánh xạ sang quyền của công cụ Trợ lý AI hiện có: `stock.read` ← `stock.view`; `stock.cost.read` ← `stock.cost.view`; `report.read` ← `report.view`; `receipt.draft.create` ← `stock.receive`; `issue.draft.create` ← `stock.adjust`; `draft.confirm`/`document.confirm` ← quyền gốc của loại phiếu (nhập ← `stock.receive`; kiểm kê/chuyển/xuất ← `stock.adjust`).

## 5. Ma trận vai trò → quyền (đề xuất)

Vai trò lấy nguyên từ Ecosystem; chỉ ánh xạ sang quyền của TH Clinic. `✓` = có, `–` = không. Cột `OWNER` luôn đủ mọi quyền.

| Quyền | OWNER | MANAGER | RECEPTIONIST | DOCTOR | TECHNICIAN | CASHIER | PHARMACIST | STOREKEEPER |
|---|---|---|---|---|---|---|---|---|
| `patient.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – | – |
| `patient.manage` | ✓ | ✓ | ✓ | – | – | – | – | – |
| `appointment.view/manage` | ✓ | ✓ | ✓ | view | – | – | – | – |
| `queue.view` | ✓ | ✓ | ✓ | ✓ | – | ✓ | – | – |
| `queue.manage` | ✓ | ✓ | ✓ | ✓ (gọi số) | – | – | – | – |
| `visit.view` | ✓ | ✓ | – | ✓ | ✓ | ✓ | ✓ | – |
| `visit.write` | ✓ | ✓ | – | ✓ | – | – | – | – |
| `visit.complete` | ✓ | ✓ | – | ✓ | – | – | – | – |
| `visit.reopen` | ✓ | ✓ | – | – | – | – | – | – |
| `catalog.view` | ✓ | ✓ | – | ✓ | – | – | ✓ | ✓ |
| `catalog.manage` | ✓ | ✓ | – | – | – | – | ✓ | ✓ |
| `stock.view` | ✓ | ✓ | – | – | – | – | ✓ | ✓ |
| `stock.cost.view` | ✓ | ✓ | – | – | – | – | – | ✓ |
| `stock.receive` | ✓ | ✓ | – | – | – | – | – | ✓ |
| `stock.adjust` | ✓ | ✓ | – | – | – | – | – | ✓ |
| `report.view` + `dataset.inventory` | ✓ | ✓ | – | – | – | – | ✓ | ✓ |
| `dataset.clinical` | ✓ | ✓ | – | – | – | – | – | – |
| `report.create` | ✓ | ✓ | – | – | – | – | – | – |
| `report.manage` | ✓ | – | – | – | – | – | – | – |
| `assistant.use` | ✓ | ✓ | – | ✓ | – | – | ✓ | ✓ |
| `staff.view` | ✓ | ✓ | – | – | – | – | – | – |
| `staff.manage` | ✓ | ✓ | – | – | – | – | – | – |
| `org.manage`, `workflow.manage` | ✓ | – | – | – | – | – | – | – |
| `audit.view` | ✓ | – | – | – | – | – | – | – |
| `org.view`, `subscription.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Ghi chú về các chỗ chưa chắc (cần chốt ở mục 11): `visit.complete` của DOCTOR **và** PHARMACIST vì ở quy trình Express bác sĩ hoàn thành và trừ kho, ở quy trình có chặng Cấp thuốc thì dược sĩ (**đã bỏ khỏi PHARMACIST**, quyết định D49 của Ecosystem ngày 2026-12-23: hoàn thành phiếu không còn trừ kho, dược sĩ xuất kho ở Quầy dược bằng `pharmacy.dispense`; hủy phiếu bán cần quyền riêng `pharmacy.void`, mặc định chỉ Quản lý, quyết định D51 ngày 2026-12-25); `visit.reopen` chỉ cho quản lý trở lên vì hoàn kho là thao tác ghi sổ; `stock.cost.view` loại bỏ khỏi dược sĩ; `queue.view` của CASHIER để thấy ai vừa khám xong khi chặng Thu ngân bật.

Quyền hiệu lực còn bị **chặn bởi cờ gói**: `assistant.use` cần `ALLOW_ASSISTANT`; `stock.*` và `dataset.inventory` cần `ALLOW_INVENTORY` (danh mục thuốc `catalog.*` **không** gắn cờ kho vì kê toa cần tra thuốc kể cả khi gói không có kho); truy cập bằng app mobile cần `ALLOW_MOBILE` (nối cờ ở bước R6).

## 6. Nguồn vai trò và đồng bộ

**Thêm cột trên `doctor_accounts`:** `roles text[]` (vai trò hiệu lực), `is_owner boolean`, `roles_synced_at timestamptz`. Không lưu ma trận quyền trong DB: quyền được **tính** từ vai trò mỗi lần cần (một nguồn sự thật, theo quy ước repo).

**Ai là nguồn vai trò:**
- Tài khoản **đã liên kết** (`external_subject`): Ecosystem là nguồn. `roles`/`is_owner` là bản chụp, ghi đè mỗi lần đồng bộ.
- Tài khoản **chỉ ở TH Clinic** (không liên kết): chủ phòng khám chọn vai trò khi tạo/sửa trong tab Nhân viên; Ecosystem không biết người này.

**Khi nào đồng bộ** (khắc phục luôn giới hạn của T6, "khóa từ Ecosystem chỉ có hiệu lực khi mở màn Tài khoản"):
1. **Lúc đăng nhập** (thử tối đa 3 giây; lỗi hoặc quá hạn thì dùng bản chụp hiện có, không chặn đăng nhập): cập nhật vai trò và **kiểm tra nhân sự có bị khóa không**.
2. Khi mở tab Nhân viên (như hiện nay) và nút "Đồng bộ ngay".
3. Khi làm mới phiên (refresh token), tối đa một lần mỗi 10 phút.

Độ trễ chấp nhận được: đổi vai trò bên Ecosystem có hiệu lực ở lần đăng nhập hoặc làm mới phiên kế tiếp (tối đa vài phút đến một ngày làm việc), khóa nhân sự có hiệu lực ở lần đăng nhập kế tiếp. Muốn tức thì thì cần Ecosystem đẩy sự kiện sang (ngoài phạm vi).

**Tài khoản hiện có khi bật RBAC:** tài khoản đang dùng được gán `is_owner = true` mặc định (giữ hành vi cũ); chủ phòng khám vào tab Nhân viên hạ quyền từng người sau. Luôn còn ít nhất một chủ (chặn như "luôn còn một tài khoản hoạt động" ở T6).

## 7. Điểm áp quyền

1. **Hàm trung tâm** `authorize(doctor, permission, { entitlement })` trong `src/server/authz/`: tính quyền hiệu lực = quyền theo vai trò ∩ cờ gói, trả quyết định kèm lý do (`DENIED_ROLE`, `DENIED_PLAN`). Mẫu theo `report-service/permissions.ts`; báo cáo và Trợ lý **dùng lại** hàm này thay cho resolver riêng.
2. **Route API:** bọc `withPermission("visit.write", handler)` (kiểm tra đăng nhập, quyền, ghi `audit_events` khi từ chối ở các thao tác ghi, trả `403 FORBIDDEN` hoặc `403 ERR_PLAN_UPGRADE_REQUIRED`). Mỗi route khai báo quyền theo phương thức (GET ≠ POST).
3. **Trang server (`(clinic)/*/page.tsx`):** `requirePagePermission(...)`; không đủ quyền thì chuyển tới trang "Bạn chưa có quyền" (403), không để lộ dữ liệu ở lần render đầu.
4. **Trợ lý AI:** công cụ chạy với quyền của **người đang chat** (đã đúng hướng với `ToolContext.actor.permissions`); thay `resolveAssistantActor` cấp đủ mọi quyền bằng ánh xạ ở mục 4. Danh sách gợi ý và công cụ ẩn bớt theo quyền; mô hình chỉ thấy công cụ người dùng dùng được.
5. **Báo cáo:** `setPermissionResolver` nối vào `authorize` (catalog dataset đã lọc theo `dataset.*`); báo cáo lưu hoặc chia sẻ chạy lại bằng quyền của **người chạy**, không phải của chủ báo cáo (đã đúng ở engine).
6. **Giao diện:** `GET /api/auth/session` trả thêm `roles` và `permissions` hiệu lực; menu, nút, tab ẩn theo `usePermissions()`. Mobile dùng cùng endpoint.
7. **Che trường nhạy cảm:** `stock.cost.view` thiếu thì bỏ giá nhập khỏi phản hồi (danh mục thuốc, phiếu nhập, báo cáo, Trợ lý), không chỉ ẩn ở UI.

## 8. Bảng route → quyền

| Nhóm route | GET | Ghi |
|---|---|---|
| `clinical/patients*`, `addresses/*` | `patient.view` | `patient.manage` |
| `clinical/appointments*` | `appointment.view` | `appointment.manage` (arrive/cancel/no-show cùng quyền; phiếu nháp do arrive sinh ra là hệ quả của việc tiếp đón nên **không** đòi thêm `visit.write`, nếu không lễ tân không đánh dấu đến được) |
| `clinical/queue*` | `queue.view` | `queue.manage` (lấy số sinh phiếu nháp nhưng cũng không đòi `visit.write`, lý do như trên) |
| `clinical/visits*`, `prescription*`, `attachments*` | `visit.view` | `visit.write` |
| `visits/:id/complete` | – | `visit.complete` |
| `visits/:id/reopen`, `cancel` | `stock-deductions`: `visit.view` | `visit.reopen` |
| `medicines*` | `catalog.view` | `catalog.manage` |
| `inventory/stock*`, `ledger`, `lots`, `locations`, `reports/stock`, `alerts` | `stock.view` | `alerts` POST (đã xem): `stock.view` |
| `inventory/receipts*` (kể cả ocr-parse, đính kèm, close) | `stock.view` | `stock.receive` |
| `inventory/count*`, `transfers*`, `operations`, `dispatch*` | `stock.view` | `stock.adjust` |
| `reports/datasets`, `run`, `values` | `report.view` | `run` là POST đọc: `report.view` + `dataset.*` theo dataset |
| `reports/saved*`, `dashboards*` | `report.view` | `report.create` (chia sẻ/sửa của người khác: `report.manage`) |
| `reminders/revisits*` | `visit.view` | – |
| `assistant/*` | `assistant.use` | theo công cụ (mục 7.4); `drafts/:id/confirm` theo loại phiếu |
| `accounts*` | `staff.view` | `staff.manage` |
| `settings` | `org.view` | `org.manage` (tên) hoặc `workflow.manage` (quy trình) |
| `auth/*`, `health` | công khai hoặc "đã đăng nhập" | tự đổi mật khẩu luôn được |

Trang tương ứng dùng cùng quyền đọc của route; menu "Cấu hình hệ thống" cần `org.view` nhưng từng tab ẩn theo quyền riêng.

## 9. Chi nhánh (để chỗ móc, chưa làm)

`authorize` nhận tham số tùy chọn `branchId` và trả thêm `branchScope` (danh sách chi nhánh của nhân viên, từ `branchIds` đã đồng bộ). Giai đoạn này `branchScope = tất cả` vì dữ liệu chưa mang `branch_id`. Khi làm đa chi nhánh thật, các truy vấn sẽ lọc theo `branchScope`; RBAC không phải thiết kế lại.

## 10. Lộ trình, kiểm thử và nghiệm thu

**Chế độ chuyển đổi** `RBAC_MODE = off | shadow | enforce` (mặc định `off`):
- `shadow`: tính quyết định và **chỉ ghi log** `rbac_would_deny` (không chặn), để xem phòng khám thật sẽ bị chặn ở đâu trước khi bật.
- `enforce`: chặn thật.

**Các bước (story):**

| Story | Nội dung | Nghiệm thu chính |
|---|---|---|
| R1 | Migration `roles`, `is_owner`, `roles_synced_at`; mặc định tài khoản cũ là chủ; đồng bộ lúc đăng nhập/làm mới phiên/mở màn Nhân viên; kiểm tra khóa lúc đăng nhập | Đồng bộ lỗi không chặn đăng nhập; nhân sự bị khóa bên Ecosystem không đăng nhập được; luôn còn một chủ |
| R2 | Module `authz` (danh mục quyền, ma trận, `authorize`, `withPermission`, `requirePagePermission`), chế độ `RBAC_MODE`, `session` trả quyền | Test ma trận từng vai trò; quyền = vai trò ∩ cờ gói; `off` không đổi hành vi |
| R3 | Áp vào route clinical (bệnh nhân, lịch hẹn, phòng chờ, phiếu khám) | Mỗi route có test cho vai trò được/không được; `complete` và `reopen` tách quyền |
| R4 | Áp vào route kho và danh mục thuốc; che giá nhập theo `stock.cost.view` | Thủ kho thấy giá nhập, dược sĩ không (kể cả báo cáo và Trợ lý); ledger/FEFO/idempotency không đổi |
| R5 | Nối báo cáo (`setPermissionResolver`), Trợ lý AI (quyền theo người chat) | Dataset và công cụ ẩn đúng; xóa nhầm quyền không làm chạy được báo cáo của người khác |
| R6 | Giao diện: menu/nút/tab theo quyền, trang 403, chọn vai trò khi tạo tài khoản cục bộ; nối cờ `ALLOW_INVENTORY`, `ALLOW_MOBILE` | Smoke test từng vai trò; hồi quy flow đăng nhập → trang chủ → route clinic → đăng xuất |
| R7 | Bật `shadow` ở môi trường thật, xem log, rồi `enforce` | Không có `rbac_would_deny` bất ngờ trong thời gian quan sát đã thỏa thuận |

**Cổng kiểm thử bắt buộc:**
- **Test phủ route:** liệt kê mọi `route.ts` trong `src/app/api` và mọi `page.tsx` của `(clinic)`; test thất bại nếu có cái chưa khai báo quyền (ngăn quên khi thêm route mới).
- **Test ma trận:** mỗi cặp (vai trò, route ghi) có kỳ vọng cho/chặn, sinh từ một bảng dữ liệu duy nhất, so với tài liệu này.
- **Hồi quy chéo story:** các flow Epic 1/2/3 hiện có vẫn chạy với chủ phòng khám; kho và FEFO không đổi hành vi.
- Test integration trên PostgreSQL thật, không mock DB.

## 11. Rủi ro và quyết định cần chủ dự án chốt

**Rủi ro:** (1) khóa nhầm người đang khám nếu ma trận sai, giảm bằng `shadow` và mặc định tài khoản cũ là chủ; (2) vai trò lệch giữa hai hệ thống khi Ecosystem chết lâu, giảm bằng bản chụp và nút đồng bộ; (3) quyền của Ecosystem (`visit.examine`, `stock.receive`...) khác tên quyền TH Clinic, nên ánh xạ ở mục 5 là điểm dễ sai, cần chủ dự án duyệt từng ô; (4) sót route mới sau này, giảm bằng test phủ route.

**Đã chốt (2026-11-10, theo đề xuất):**
1. Ma trận mục 5 được duyệt như đề xuất (`visit.complete` cho bác sĩ, dược sĩ, quản lý, chủ; `visit.reopen` chỉ quản lý và chủ; giá nhập chỉ chủ, quản lý, thủ kho). Sẽ xem lại khi có phòng khám thật chạy `shadow`.
2. Tài khoản đang dùng khi bật RBAC mặc định là **chủ**.
3. Đồng bộ lúc đăng nhập chờ tối đa **3 giây**, lỗi thì dùng bản chụp.
4. **Không** làm phân tách nhiệm vụ ở giai đoạn này.
5. Tài khoản chỉ ở TH Clinic **tự chọn vai trò trong TH Clinic**; không bắt buộc có nhân sự bên Ecosystem.
6. **Không** có vai trò tùy biến; ma trận cố định theo code để khớp Ecosystem.

## 12. Chưa xác minh

Ma trận mục 5 và bảng route mục 8 là đề xuất dựa trên tên route và tên quyền, chưa soát từng handler; số route (~130) đếm từ tên file. Chưa kiểm tra mobile (`apps/mobile`) gọi những route nào để bảo đảm không gãy khi bật RBAC. Chưa đo ảnh hưởng hiệu năng của việc nạp vai trò mỗi request (dự kiến không đáng kể vì chỉ thêm cột vào truy vấn tài khoản đã có).

## 13. Tiến độ triển khai

- **R1 (xong):** vai trò và cờ chủ trên tài khoản, đồng bộ lúc đăng nhập, làm mới phiên và mở màn Nhân viên.
- **R2 (xong):** `src/server/authz/` gồm danh mục quyền, ma trận vai trò, `authorize`/`effectivePermissions`, `withPermission` (route), `requirePagePermission` (trang), chế độ `RBAC_MODE` (`off` mặc định); `GET /api/auth/session` trả `rbac.permissions` và `rbac.enforced`; trang `/forbidden`. **Chưa route hay trang nào dùng `withPermission`** nên hành vi chưa đổi; R3 trở đi áp từng nhóm route.
- **R3 (xong):** guard cho toàn bộ route `clinical/*`, `reminders/*`, `addresses/*` (qua `guardRoute`) và trang bệnh nhân, lịch hẹn, phòng chờ, phiếu khám. Test phủ route kiểm tra mọi handler đã khai báo quyền và ma trận vai trò × route chạy ở chế độ `enforce`.
- **R4 (xong):** guard cho toàn bộ route `inventory/*` (trừ `inventory/ledger`, đường ghi ledger cũ chỉ để phát triển và kiểm thử, tự chặn ở production và không có người dùng đăng nhập, nên cố ý không bọc) và `medicines/*` và các trang kho, danh mục thuốc, báo cáo. Giá nhập (`purchasePrice`) bị bỏ khỏi mọi phản hồi JSON của hai nhóm route này và khỏi dữ liệu trang server khi người xem thiếu `stock.cost.view` (chỉ ở chế độ `enforce`). Ba điều chỉnh so với bản đầu của spec: (1) `GET /api/inventory/stock` chấp nhận **một trong** `stock.view` hoặc `visit.write`, vì màn kê toa của bác sĩ tra tồn khi kê; (2) **thêm thuốc** (`POST /api/medicines`) cần cả `catalog.manage` và `stock.cost.view` vì phải nhập giá nhập; (3) **sửa thuốc** bởi người không xem được giá vốn (dược sĩ) giữ nguyên giá nhập đang lưu, không để họ ghi đè bằng giá trị thiếu.
- **R5 (xong):** báo cáo và Trợ lý AI dùng chung quyền hiệu lực. Báo cáo: `ReportActor` mang danh sách quyền (enforce) hoặc danh sách để ghi log (shadow); dataset kho cần `dataset.inventory` (và cờ `ALLOW_INVENTORY`), dataset lâm sàng cần `dataset.clinical`, tạo/sửa/xóa báo cáo đã lưu và dashboard cần `report.create`, chia sẻ cần `report.manage`; báo cáo lưu chạy lại bằng quyền của người chạy. Trợ lý: mọi route `assistant/*` cần `assistant.use`; quyền công cụ suy ra từ vai trò (`stock.read` ← `stock.view`, `stock.cost.read` ← `stock.cost.view`, `report.read` ← `report.view`, tạo nháp nhập ← `stock.receive`, tạo nháp xuất ← `stock.adjust`); xác nhận phiếu nháp hoặc duyệt phiếu chờ cần đúng quyền của loại phiếu; báo cáo trong chat dùng dataset theo quyền của người chat.
- **R6 (xong):** giao diện theo quyền. Layout truyền quyền hiệu lực xuống `PermissionsProvider` (chỉ có tác dụng khi `enforce`); menu và mục con Quản lý kho lọc theo `NAV_PERMISSIONS`, nút Trợ lý AI ẩn khi thiếu `assistant.use`, trang chủ chuyển tới dashboard Báo cáo hoặc trang đầu tiên vào được khi không có Trợ lý, việc cần làm chỉ lấy dữ liệu người dùng được xem, tab Cấu hình theo quyền (Nhân viên cần `staff.view`), nút tạo ở các màn bệnh nhân, phiếu khám, danh mục thuốc, nhập kho, kiểm kê/chuyển/xuất và nút ghi ở lịch hẹn, phòng chờ, nhân viên, cấu hình, báo cáo bị khóa khi thiếu quyền. Route `accounts/*` (staff.view/manage) và `settings` (org.view; sửa tên cần org.manage, sửa quy trình cần workflow.manage) đã áp quyền. Cờ `ALLOW_MOBILE`: mọi API gọi bằng Bearer (app mobile) bị chặn ở proxy, `auth/mobile/login` và `refresh` kiểm tra tại route; `ALLOW_INVENTORY` đã nối ở R4/R5.
- **Rà soát app mobile:** `apps/mobile` chỉ gọi các nhóm route đã bọc quyền ở R3/R4 (bệnh nhân, phiếu khám, toa, tệp đính kèm, hoàn thành phiếu, tồn kho, vị trí, phiếu nhập, kiểm kê/chuyển/xuất qua `inventory/*`, danh mục thuốc và ảnh, nhắc tái khám, cảnh báo, địa chỉ, đăng nhập và đổi mật khẩu); không gọi lịch hẹn, phòng chờ, báo cáo, Trợ lý hay cấu hình. Khi bật `enforce`, một vai trò thiếu quyền sẽ nhận 403 như web; app mobile chưa có màn hình xử lý 403 riêng (việc của app, ghi nhận để làm sau).
- **Bổ sung sau R6:** thêm quyền `payment.collect` (Thu ngân, Quản lý) và `payment.void` (Quản lý) và `dataset.payment` (Thu ngân có thêm `report.view` để tự đối soát cuối ngày; Quản lý) cho chặng Thu ngân của phòng chờ; tab Vai trò cho chủ phòng khám chỉnh quyền của 7 vai trò có sẵn (bảng `role_permission_overrides`, đè lên ma trận mặc định trong code, khôi phục được).
