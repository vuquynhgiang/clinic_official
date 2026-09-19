---
title: AppSheet Parity Matrix — TH Clinic
status: needs-live-audit
updated: 2026-09-19
owner: Product/BA
approver: Chủ phòng khám
---

# AppSheet Parity Matrix

Mục tiêu: chứng minh Web giữ lại, thay thế hoặc chủ động loại bỏ mọi capability đang được dùng trước Cutover. Không được đổi trạng thái tài liệu thành `approved` khi còn dòng `TO_AUDIT`.

## Capability đã biết từ tài liệu

| ID | Nguồn AppSheet/Sheets/Drive | Capability hiện tại | Disposition Web | PRD | Trạng thái |
|---|---|---|---|---|---|
| PAR-001 | `PATIENTS` | Quản lý bệnh nhân, lịch sử qua `REF_ROWS` | Migrate; lịch sử qua quan hệ/query | FR-3–FR-5 | MAPPED |
| PAR-002 | `PATIENTS.MobilePhone` | Chuẩn hóa số điện thoại | Replace bằng chuẩn hóa chuỗi có giữ raw source | FR-3 | MAPPED |
| PAR-003 | `TRANSACTIONS` | Lượt khám/siêu âm | Migrate vào Lượt khám và Phiên bản lượt khám | FR-6–FR-9 | MAPPED |
| PAR-004 | `TRANSACTIONS` dereference | Name/address/birth/gender/phone lặp | Retire; dùng Patient revision/snapshot có chủ đích | NFR-7, Addendum | MAPPED |
| PAR-005 | `TRANSACTIONS` | Tính tiền khám + thuốc | Replace bằng snapshot/posting backend | FR-8, FR-30–FR-31 | MAPPED |
| PAR-006 | `MEDICINE_TRANS` | Dòng Toa thuốc, lookup giá, tính thành tiền | Migrate/replace bằng Phiên bản toa thuốc và backend validation | FR-22–FR-30 | MAPPED |
| PAR-007 | `MEDICINES` | Danh mục, giá, cảnh báo hạn | Migrate/normalize; cảnh báo tính khi đọc | FR-11–FR-15, FR-33 | MAPPED |
| PAR-008 | `CONFIG.Date` | `TODAY()+1` | Xác minh mục đích; recompute hoặc retire-with-approval | FR-40 | TO_AUDIT |
| PAR-009 | `CONFIG.Count` | Đếm notification | Replace bằng dashboard/cảnh báo | FR-32–FR-33 | MAPPED |
| PAR-010 | AppSheet Bot PDF | Trigger từ thay đổi `TRANSACTIONS` | Retire Bot; Web tạo phiếu in/PDF theo yêu cầu từ phiếu khám mới và tự fill dữ liệu vào template | FR-10 | APPROVED-RETIRE |
| PAR-011 | Google Docs template | Phiếu hai cột chữ–hình | Replace; cần golden-file UAT | FR-10 | TO_AUDIT |
| PAR-012 | Google Drive | Ảnh siêu âm/PDF lịch sử | Copy hoặc archive truy cập từ Web | FR-36, §12.2 | TO_AUDIT |
| PAR-013 | Inventory plan | Barcode/quy cách | Build trực tiếp trên Web; không tạo Bot AppSheet mới | FR-12–FR-13 | MAPPED |
| PAR-014 | Inventory plan | Vị trí/QR/lô/ledger/receiving | Build trực tiếp trên Web | FR-14–FR-21 | MAPPED |
| PAR-015 | Inventory plan | Bot tự động xuất khi thêm toa | Retire cho V1; thay bằng xác nhận phát thủ công | FR-23–FR-25 | APPROVED-RETIRE |

## Inventory cần audit trên ứng dụng thật

### Snapshot audit trực tiếp ngày 2026-09-19

- Ứng dụng: `TH Clinic` / AppSheet app `Ultrasound-853917765`.
- Nguồn dữ liệu đang hiển thị: Google Sheets, source `Ultrasound`.
- Năm bảng đã xác nhận: `Config` (5 cột), `Medicines` (11 cột), `MedicineTrans` (7 cột), `Patients` (10 cột), `Transactions` (29 cột).
- View người dùng đã quan sát được trong cấu hình: `Patients`, `Transactions gallery`, `Hạn sử dụng thuốc`, `Báo cáo doanh thu`, `Medicines`; preview hiện có `Danh sách bệnh nhân`, `Nhắc hẹn lịch khám`, `Hạn sử dụng thuốc`.
- Action đã quan sát: system-generated `Add`/`Edit` cho `Medicines`; AppSheet cũng quản lý nhóm action cho `MedicineTrans`, `Patients`, `Transactions` nhưng cần mở từng nhóm để phân loại action nghiệp vụ và action hệ thống.
- Automation đã quan sát: bot `Print Report` thuộc `Transactions`, event `Print Report Transactions`, process có bước `Print PDF`; quyết định mới là retire Bot này, thay bằng thao tác tạo phiếu in trực tiếp trên Web.
- Công thức nghiệp vụ đã xác nhận: `UNIQUEID()`, tự tăng lần khám theo bệnh nhân, `REF_ROWS` cho quan hệ con, tra giá thuốc bằng `LOOKUP`, tính thành tiền bằng `quantity * unit price`, tổng tiền thuốc bằng `SUM`.
- Chưa thu được record count/export/checksum hoặc bằng chứng đầy đủ cho view/action/bot/template; các mục này vẫn chặn sign-off.

Ghi một dòng riêng cho từng mục; không gom nhiều View/Action/Bot vào một dòng.

| ID | Loại | Tên hiển thị/tên kỹ thuật | Người dùng dùng để làm gì | Tần suất | Disposition | PRD/UAT | Trạng thái |
|---|---|---|---|---|---|---|---|
| LIVE-001 | View | Danh sách bệnh nhân; Nhắc hẹn lịch khám; Hạn sử dụng thuốc | Tra cứu bệnh nhân, theo dõi lịch hẹn, theo dõi thuốc sắp hết hạn | Hằng ngày | Giữ capability, triển khai bằng Web query/dashboard | FR-3–FR-5, FR-33, UAT-PARITY-01 | PARTIAL — cần xác nhận cấu hình view/filter và tần suất |
| LIVE-002 | Form | Patients, Transactions, MedicineTrans, Medicines | Nhập hồ sơ, lượt khám/siêu âm, dòng thuốc, danh mục thuốc | Hằng ngày | Migrate với validation backend và workflow trạng thái | FR-3–FR-9, FR-22–FR-31 | PARTIAL — đã thấy schema; cần walkthrough từng form |
| LIVE-003 | Action | System `Add`/`Edit` cho `Medicines`; nhóm action của `MedicineTrans`, `Patients`, `Transactions` | Tạo/sửa dữ liệu và thao tác nhanh trên hồ sơ/đơn thuốc | Hằng ngày | Thay bằng command/API có permission và state transition rõ ràng | FR-3–FR-9, FR-22–FR-31 | PARTIAL — cần mở từng nhóm để phân biệt action nghiệp vụ |
| LIVE-004 | Bot/Automation | `Print Report` trên `Transactions` → `Print Report Transactions` → `Print PDF` | Sinh phiếu khám/PDF khi có event giao dịch | Theo event | Retire; Web có nút `Tạo phiếu in`/`In phiếu khám`, fill template theo phiên bản lượt khám | FR-10 | RESOLVED — không dùng Bot trong Web |
| LIVE-005 | Slice/Filter | Chưa xác định đầy đủ | Lọc danh sách, cảnh báo hạn, hồ sơ liên quan |  | Thay bằng query/filter có test | FR-5, FR-33 | TO_AUDIT |
| LIVE-006 | Report/Dashboard | `Báo cáo doanh thu` | Báo cáo doanh thu | Hằng ngày/tháng | Migrate capability; xác nhận metric, bộ lọc và định dạng hiện dùng | FR-34–FR-35 | PARTIAL — cần walkthrough report và số liệu đối soát |

## Điều kiện ký duyệt

- Không còn dòng `TO_AUDIT` hoặc ô disposition trống.
- Mỗi mục giữ lại có FR và bằng chứng UAT.
- Mỗi mục loại bỏ có lý do và chữ ký/phê duyệt của chủ phòng khám.
- Bác sĩ thực hiện một ngày làm việc mẫu trên Web mà không cần mở AppSheet để hoàn tất nghiệp vụ mới.
