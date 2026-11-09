---
title: 'Lịch hẹn và phòng chờ lấy số thứ tự'
type: 'planning'
created: '2026-11-09'
status: 'draft'
---

# Lịch hẹn và phòng chờ lấy số thứ tự

## 1. Mục tiêu

Nhân viên đặt được lịch hẹn trên giao diện lịch giống Google Calendar; khi bệnh nhân đến thì vào phòng chờ, nhận số thứ tự và được gọi theo thứ tự. Lịch hẹn đến thì sinh ra lượt khám (`Visit`).

## 2. Giả định (chờ chủ phòng khám xác nhận)

Bốn câu hỏi mở chưa được trả lời; spec này lấy **phương án nhỏ nhất** để không đoán nghiệp vụ:

| # | Câu hỏi | Giả định trong spec | Nếu khác |
|---|---|---|---|
| A1 | "Mỗi giai đoạn" có số riêng không? | **Một số thứ tự duy nhất** cấp lúc bệnh nhân đến, theo bệnh nhân suốt lượt khám. Hàng đợi chỉ cho các bước hiện có: **Chờ khám → Đang khám → Xong**. | Hàng đợi riêng từng chặng (tiếp đón, cận lâm sàng, thu ngân, cấp thuốc) chỉ có nghĩa khi các chặng đó tồn tại; làm sau cấu hình quy trình (T4) và là story riêng, lớn. |
| A2 | Có dựng chặng mới không? | **Không.** Không thêm tiếp đón/thu ngân/cận lâm sàng/cấp thuốc. FEFO và trừ kho vẫn chỉ chạy khi hoàn thành phiếu khám. | - |
| A3 | Ai đặt lịch? | **Chỉ nhân viên** trong TH Clinic. | Bệnh nhân tự đặt (web/Zalo) là phạm vi hệ sinh thái, cần cổng công khai và chống lạm dụng. |
| A4 | Màn hình gọi số công khai? | **Chưa.** Chỉ danh sách hàng đợi cho nhân viên. | Màn hình TV phòng chờ là story nhỏ thêm sau. |

## 3. Thư viện lịch

**FullCalendar** (`@fullcalendar/react`, MIT, React 19, bản 7.x; phụ thuộc `temporal-polyfill`). Chế độ Tháng/Tuần/Ngày/Danh sách, kéo thả đổi giờ, bấm ô trống để tạo. Không dùng gói trả phí (timeline theo tài nguyên). Chủ đề qua token CSS (`--primary`, `--line`, `--surface`), không hardcode màu; ngôn ngữ `vi`; múi giờ `Asia/Ho_Chi_Minh`. Cần kiểm tra tương thích React Compiler khi cài.

## 4. Mô hình dữ liệu (đề xuất)

**`Appointment`**: `id`, `patientId`, `scheduledAt` (`timestamptz`, thời điểm), `durationMinutes`, `reason`, `status` (`BOOKED` | `ARRIVED` | `CANCELLED` | `NO_SHOW`), `cancelReason?`, `visitId?` (set khi đến), `createdBy`, `createdAt`, `updatedAt`. Mã lịch hẹn `<prefix><ddMMyy>-<NNN>` do backend cấp trong transaction theo quy ước hiện có. Không lưu dữ liệu tính lại được.

**`QueueTicket`**: `id`, `queueDate` (`@db.Date`, ngày nghiệp vụ theo `CLINIC_TIME_ZONE`), `number` (Int), `patientId`, `appointmentId?`, `visitId?`, `status` (`WAITING` | `IN_PROGRESS` | `DONE` | `CANCELLED`), `calledAt?`, `createdBy`, `createdAt`. Ràng buộc DB: `UNIQUE(queueDate, number)`. Số được cấp bằng bộ đếm theo ngày trong cùng transaction (như `PatientCodeSequence`/`InventoryDocumentCodeSequence`), reset mỗi ngày; client không tự sinh.

Quy ước thời gian: `scheduledAt`, `calledAt` là thời điểm (UTC, ISO 8601 có offset); `queueDate` là ngày lịch `YYYY-MM-DD`. "Hôm nay" luôn do backend quyết định theo `Asia/Ho_Chi_Minh`, dùng `src/shared/clinic-date.ts`.

## 5. Stories

### L1 - Lịch hẹn: API và dữ liệu
- Migration + `Appointment`; tạo/sửa/đổi giờ/hủy; chỉ `BOOKED` sửa trực tiếp, đã `ARRIVED` hoặc `CANCELLED` giữ nguyên lịch sử.
- Idempotency key + request hash cho thao tác tạo (có thể retry), dùng `withTransactionRetry`.
- Chống trùng: cùng bệnh nhân có hai lịch `BOOKED` chồng giờ thì cảnh báo (không chặn cứng, bác sĩ quyết).
- Test tích hợp trên PostgreSQL thật; audit mọi thay đổi.
- **AC:** tạo, đổi giờ, hủy có lý do; retry cùng key không tạo trùng; giờ lưu UTC, API trả ISO có offset.

### L2 - Lịch hẹn: giao diện FullCalendar
- Menu "Lịch hẹn"; Tháng/Tuần/Ngày/Danh sách; bấm ô trống mở modal tạo (`ModalTitle`, icon Plus); bấm sự kiện xem/sửa/hủy; kéo thả đổi giờ gọi API đổi giờ (hoàn tác nếu lỗi).
- Màu theo trạng thái qua token; bố cục compact (không lặp tiêu đề ba dòng); hỗ trợ giao diện tối.
- Chọn bệnh nhân bằng popup tìm kiếm có sẵn, không tạo luồng nhập bệnh nhân mới riêng.
- **AC:** giờ hiển thị đúng `Asia/Ho_Chi_Minh` bất kể múi giờ trình duyệt; không hydration mismatch; smoke test route mới và regression route cũ.

### L3 - Phòng chờ: cấp số và hàng đợi
- Nút "Bệnh nhân đến" trên lịch hẹn, và nút "Thêm vào phòng chờ" cho khách vãng lai (không hẹn).
- Cấp số thứ tự theo ngày trong transaction; lịch hẹn → `ARRIVED`, gắn `visitId` và tạo `Visit` `DRAFT` trong cùng transaction (không tạo trùng khi bấm hai lần).
- Màn "Phòng chờ": danh sách theo số, nút Gọi (→ `IN_PROGRESS`) / Hủy; tự chuyển `DONE` khi phiếu khám hoàn thành.
- **AC:** hai người bấm cùng lúc không trùng số; sang ngày mới số về 1; hủy/mở lại phiếu không làm sai số; không đụng ledger/FEFO.

### L4 - Mobile (tùy chọn, sau L1-L3)
- Tab "Lịch hẹn" hiện chỉ hiển thị nhắc hẹn tái khám (`revisitDate`); nối thêm lịch hẹn và hàng đợi cho app mobile khi API ổn định.

## 6. Ranh giới và rủi ro

- **Không thay đổi chính sách kho:** xuất kho FEFO chỉ khi hoàn thành phiếu khám; lịch hẹn và phòng chờ không ghi ledger.
- **Không phá guard "chỉ sửa lượt khám DRAFT"** (chuẩn bị cho Story 3.5, version hóa).
- **Quan hệ với `revisitDate`:** ngày tái khám trên phiếu vẫn là nguồn nhắc hẹn hiện có; việc tự sinh `Appointment` từ `revisitDate` cần quyết định riêng (tránh hai nguồn sự thật).
- **Quan hệ với cấu hình quy trình (T4):** khi các chặng thật sự tồn tại, `QueueTicket` cần mở rộng thành hàng đợi theo chặng; thiết kế hiện tại chừa chỗ (thêm cột `stage`) nhưng chưa làm.
- **Quan hệ với Ecosystem:** cờ gói (ví dụ `ALLOW_APPOINTMENTS`) quyết định bật/tắt tính năng ở T5; chưa làm.

## 7. Việc chưa xác minh

Chưa cài thử FullCalendar trong repo (cần kiểm tra React Compiler và CSS theo token). Chưa đọc chi tiết module clinical hiện có để chốt điểm gắn tạo `Visit` từ lịch hẹn.
