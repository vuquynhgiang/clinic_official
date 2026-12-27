# Lâm sàng

Code nằm ở `src/server/clinical/`. Mô hình dữ liệu xem [data-model.md](data-model.md#lâm-sàng).

## Hồ sơ bệnh nhân

**API:** `GET/POST /api/clinical/patients`, `GET/PATCH /api/clinical/patients/:id`.

- **Mã hồ sơ:** `BNyyMMdd-NNN`, cấp trong transaction bằng `patient_code_sequences` (upsert theo ngày phòng khám).
- **Dữ liệu:**
  - Họ tên (bắt buộc), giới tính (`Nam`, `Nữ`, `Khác`, `Chưa xác định`), ngày sinh (không ở tương lai), số điện thoại, địa chỉ, ghi chú.
  - `birthYear` là dữ liệu legacy từ AppSheet. UI không hiển thị trường này, nhưng khi lưu phải giữ nguyên giá trị để không xóa mất dữ liệu cũ. Không được nhập cùng lúc cả ngày sinh và năm sinh.
- **Số điện thoại:** lưu `phone_raw` như người dùng nhập, và `phone_normalized` để tìm kiếm. Tìm kiếm khớp cả các biến thể `0…`, `84…`, `+84…`.
- **Phát hiện trùng:** hồ sơ đang hoạt động trùng một giấy tờ (CCCD, mã định danh y tế, thẻ BHYT), hoặc họ tên trùng hay chứa nhau **và** trùng số điện thoại chuẩn hóa hoặc ngày sinh (`findDuplicateCandidates`).
  - Khi **tạo mới**: server trả lỗi `DUPLICATE_CANDIDATES` kèm danh sách ứng viên. Client gửi lại với `confirmDuplicate: true` trong body để vẫn tạo.
  - Khi **cập nhật**: chỉ kiểm tra khi đổi thông tin nhận diện (họ tên, số điện thoại chuẩn hóa, ngày sinh, giấy tờ). Trùng thì trả `CONFLICT` kèm ứng viên; gửi lại với `confirmDuplicate: true` để vẫn lưu. Nhờ vậy hồ sơ đã xác nhận tạo dù gần trùng vẫn sửa được địa chỉ, ghi chú.
- **Idempotency:** tạo hồ sơ bắt buộc header `Idempotency-Key`. Key trùng nhưng payload khác trả `CONFLICT`.
- **Ngừng, dùng lại** (D65): `POST /api/clinical/patients/:id/status` với `{ active: false, reason }` hoặc `{ active: true }` (`patient.manage`). Lưu `inactive_reason`, `inactivated_at`, `inactivated_by`; ghi `PATIENT_DEACTIVATED`/`PATIENT_REACTIVATED`. Từ chối ngừng khi còn phiếu khám `DRAFT` hoặc lịch hẹn `BOOKED` từ hôm nay. `GET /api/clinical/patients` nhận `state=active|inactive` (mặc định `active`).

## Lượt khám

**API:** `GET/POST /api/clinical/visits`, `GET/PUT /api/clinical/visits/:id`.

- **Tạo:**
  - Bắt buộc header `Idempotency-Key`.
  - Lượt khám tạo ra ở trạng thái `DRAFT`, **kèm một toa thuốc `DRAFT` rỗng** trong cùng transaction.
  - Thiếu `visitDate` thì server lấy ngày phòng khám hôm nay.
- **Nội dung khám** (text, mặc định rỗng): lý do khám, triệu chứng, dấu hiệu khám, chẩn đoán, kết luận, khuyến nghị.
- **Phí dịch vụ:** `serviceFee` nguyên, không âm, bội số của 1.000.
- **Tổng tiền** trả về = phí dịch vụ + tổng tiền toa.
- **Ngày hẹn tái khám** (`revisitDate`, ngày lịch, tùy chọn): khi tạo, bỏ trống nghĩa là không hẹn (lưu `null`). Khi sửa, **phải phân biệt rõ 3 trạng thái**: thiếu field trong body = giữ nguyên giá trị cũ (theo đúng cơ chế partial-update chung của update endpoint); gửi `null` tường minh = xóa ngày hẹn; gửi chuỗi `YYYY-MM-DD` = đặt/đổi ngày hẹn. Chuông thông báo trên shell (trước đây là trang `/reminders`, đã bỏ) đọc field này để nhắc lịch tái khám — xem chi tiết luồng ở phần "Nhắc lịch tái khám" cuối file.
- **Sửa:** chỉ khi lượt khám còn `DRAFT` (`updateMany ... where status = DRAFT` để chống race). Được đổi bệnh nhân, ngày khám và các trường nội dung.
- **Danh sách:** tìm theo mã hồ sơ, họ tên hoặc số điện thoại; sắp theo ngày khám mới nhất; phân trang.
- **Vị trí cơ thể** (`bodySites`: `[{ regionCode, side }]`): đánh dấu khớp/cột sống/vùng bụng liên quan, **bổ sung** cho ô chẩn đoán tự do chứ không thay thế (không tự chèn vào chẩn đoán, chỉ giữ một nguồn dữ liệu).
  - Danh mục vùng cố định trong `src/shared/body-regions.ts` (dùng chung server và UI): khớp chi trên/dưới (có trái/phải), 4 đoạn cột sống, bụng **9 vùng** (tên đã chứa phải/trái nên `side = NONE`), ngực, đầu-cổ, vùng khác. Mã vùng là khóa lưu DB nên không đổi nghĩa hay xóa mã đã dùng.
  - Quy tắc: khớp bắt buộc `LEFT`/`RIGHT`; cột sống/bụng/khác dùng `NONE`; tối đa 30 vị trí; trùng bị loại, thứ tự chuẩn hóa theo danh mục.
  - Khi tạo: thiếu hoặc `null` = không có vị trí. Khi sửa: thiếu field = giữ nguyên; mảng (kể cả rỗng) hoặc `null` = thay toàn bộ. Chỉ sửa được khi lượt khám còn `DRAFT`, ghi trong cùng transaction với phần còn lại.
  - `bodySites` được đưa vào hash idempotency chỉ khi không rỗng, nên các khóa idempotency đã lưu trước đây vẫn khớp.
- **Lịch sử theo vị trí:** `GET /api/clinical/patients/:id/body-sites[?excludeVisitId=]` → `{ clinicDate, items: [{ regionCode, side, label, count, lastVisitDate, daysSinceLast, visits[] }] }`; không tính lượt khám `CANCELLED`; `excludeVisitId` bỏ một lượt khám khỏi lịch sử (dùng khi đang sửa chính lượt đó); `daysSinceLast` tính theo ngày phòng khám (`CLINIC_TIME_ZONE`). Chỉ cung cấp số lần và ngày để bác sĩ tự đánh giá, không áp quy tắc giới hạn số mũi tiêm. UI hiển thị ở form phiếu khám (dưới sơ đồ chọn vị trí, đánh dấu "Đang chọn") và ở modal "Lịch sử khám" của bệnh nhân (`src/app/components/body-site-history.tsx`).

### Visit và Version

Theo quy ước nghiệp vụ trong `AGENTS.md`:

- Mỗi lần bệnh nhân quay lại tạo một **Visit** mới; tái khám được tính theo số Visit.
- **Version** là bản kế nhiệm của cùng một Visit sau khi đã chốt. Bản đã chốt không sửa đè mà phải tạo version mới có liên kết kế nhiệm. Draft và version không được đếm là một lần tái khám.

Hoàn thành, mở lại và hủy phiếu đã có (xem mục Toa thuốc và V3 bên dưới). **Version hóa chưa có**: mở lại đưa chính phiếu đó về `DRAFT` để sửa, không tạo bản kế nhiệm. Phần version thuộc story 3.5 (`_bmad-output/implementation-artifacts/spec-3-5-gan-anh-va-chot-phien-ban-luot-kham.md`).

## Toa thuốc

**API:**

```text
GET    /api/clinical/visits/:id/prescription                   xem toa
POST   /api/clinical/visits/:id/prescription                   thêm dòng { medicineId, quantityBase }
PUT    /api/clinical/visits/:id/prescription/lines/:lineId     sửa dòng
DELETE /api/clinical/visits/:id/prescription/lines/:lineId     xóa dòng
POST   /api/clinical/visits/:id/prescription/preview           kiểm tra tồn và đề xuất FEFO
POST   /api/clinical/visits/:id/complete                       hoàn thành phiếu: chốt phiếu/toa, KHÔNG trừ kho và không tính tiền thuốc (header Idempotency-Key)
```

- Chỉ sửa được khi **cả** lượt khám và toa đều `DRAFT`. Repository khóa hai dòng bằng `SELECT ... FOR UPDATE OF p, v` trước khi ghi.
- Mỗi dòng lưu **snapshot** đơn vị cơ sở, hệ số quy đổi và đơn giá (`price` của thuốc) tại thời điểm kê. Đổi giá thuốc sau đó không ảnh hưởng toa đã kê: sửa dòng (số lượng, liều, ghi chú) mà vẫn là thuốc cũ thì giữ snapshot; đổi sang thuốc khác thì chụp lại theo thuốc mới. Người kê không đặt được đơn giá (D52): API bỏ qua `unitPrice` nếu client gửi lên.
- `quantityBase` là số lượng theo đơn vị cơ sở. Thành tiền dòng = `quantityBase × unitPriceSnapshot`.
- Đơn vị hiển thị cạnh số lượng là `quantityUnit` (đơn vị kê đơn của thuốc, chưa có thì "Cái"), vì số lượng đếm theo đơn vị nhỏ nhất; `unitBaseSnapshot` (Hộp, Vỉ...) chỉ là đơn vị mua/bán để tính giá.
- `notes` là ghi chú tự do theo từng dòng (vd cách dùng, liều lượng chi tiết), tối đa 500 ký tự, không bắt buộc.
- `prescriptions.total_amount` được tính lại và lưu sau mỗi thay đổi dòng — đây là **nguồn duy nhất** khi đọc (không tính lại từ các dòng ở tầng đọc), kèm validate chặn vượt giới hạn `Int32`.
- Không kê được thuốc đã ngừng sử dụng.
- **Mua ngoài** (`externalPurchase`, mặc định `false`): ô tích ở cột "Mua ngoài" của toa. Thuốc có lô còn tồn đã quá hạn hoặc sắp hết hạn được tích sẵn khi thêm vào toa, và server chặn lưu hoặc hoàn thành phiếu nếu bỏ tích (`prescription-expiry.ts`). Dòng mua ngoài không tính vào `prescriptions.total_amount` và quầy dược không bán. API nhận cờ theo quy ước partial-update.
- Preview FEFO (`/prescription/preview`) chỉ đề xuất lô và vị trí, **không trừ tồn**. Màn Quầy dược dùng `/api/pharmacy/preview` cho các dòng định bán.
- **Hoàn thành phiếu** (`POST /api/clinical/visits/:id/complete`, nút "Hoàn thành phiếu" kèm hộp thoại xác nhận) chỉ chốt `Visit` DRAFT → CONFIRMED và toa trong một transaction Serializable, cấp mã đơn quốc gia; **không trừ kho, không kiểm tra tồn và không tính tiền thuốc**. Xuất kho và thu tiền thuốc làm ở **Quầy dược** (xem mục "Quầy dược" bên dưới).
- **Mở lại phiếu đã hoàn thành để chỉnh sửa** (`POST /api/clinical/visits/:id/reopen`, header `Idempotency-Key`, body `{ reason }` bắt buộc): cùng cơ chế hoàn kho như hủy (bút toán `NHAP` mới đúng lô/vị trí đã xuất, bút toán xuất cũ giữ nguyên) nhưng `Visit` và toa **trở về `DRAFT`** để sửa; lưu `reopen_reason`/`reopened_at` (lần gần nhất), audit `VISIT_REOPENED`. Các lần hoàn thành đã hoàn kho được đánh dấu `reverted` trong `prescription_dispense_requests` nên chu kỳ hoàn thành → mở lại → hoàn thành → mở lại không hoàn trùng; gọi lại **khóa hoàn thành cũ** sau khi mở lại bị từ chối (409) thay vì trả kết quả cũ. Hoàn kho chỉ có với phiếu hoàn thành theo quy trình cũ (đã trừ kho lúc hoàn thành); phiếu hoàn thành bây giờ không trừ kho nên không có gì để hoàn, và hoàn thành lại cũng không trừ kho. Mở lại và hủy bị chặn khi phiếu đã có khoản thu đang hiệu lực hoặc còn phiếu bán thuốc ACTIVE.
- **Hủy hẳn phiếu đã hoàn thành** (`POST /api/clinical/visits/:id/cancel`, header `Idempotency-Key`, body `{ reason }` bắt buộc ≤ 500 ký tự): chỉ áp dụng cho `Visit.status = CONFIRMED`, một lần duy nhất. Trong cùng transaction Serializable: ghi **bút toán `NHAP` mới** cho từng lô/vị trí đã xuất (lấy từ kết quả phân bổ đã lưu ở `prescription_dispense_requests`, nên đúng cả các phiếu hoàn thành bằng quy trình cũ), chuyển `Visit` và toa sang `CANCELLED`, lưu `cancel_reason`/`cancelled_at`/`cancelled_by`, ghi audit `VISIT_CANCELLED` (không chứa nội dung lâm sàng). **Sổ kho append-only**: bút toán xuất cũ giữ nguyên. Bước hoàn kho cố ý bỏ qua check vị trí/thuốc `active`. Phiếu đã hủy khóa sửa, không còn trong lịch sử theo vị trí, nhắc tái khám và doanh thu hôm nay. `GET /api/clinical/visits/:id/stock-deductions` liệt kê phần đã xuất (và `restored` nếu đã hoàn) để UI xem trước phần sẽ hoàn.

## Nhắc lịch tái khám (Story 5.3)

Module riêng `src/server/reminders/` (không nằm trong `clinical`, tương tự cách `inventory-alert` tách khỏi `inventory` core), đọc `Visit.revisitDate` để tạo 2 nhóm nhắc hẹn.

**API:** `GET /api/reminders/revisits` → `{ clinicDate, dueToday: RevisitReminder[], overdue: RevisitReminder[], total }`.

- **Ứng viên:** mọi `Visit` có `revisitDate` khác null trong 365 ngày gần nhất tính tới ngày phòng khám hiện tại (`PrismaRevisitReminderRepository.listCandidates`) — đủ phủ hết nhóm `OVERDUE` mà không quét toàn bảng; quá hạn lâu hơn mức này coi như không còn hữu ích để nhắc.
- **Bỏ qua:** phiếu đã hủy, bệnh nhân ngưng hoạt động; nhiều phiếu cùng hẹn một ngày chỉ lấy một dòng.
- **Đã xử lý (ẩn khỏi cả 2 nhóm):** bệnh nhân có **bất kỳ** `Visit` chưa hủy nào với `visitDate` **từ** `revisitDate` trở đi (kể cả quay lại đúng ngày hẹn) — không cần đúng là lượt tái khám, chỉ cần có quay lại khám là coi như xong. Xác định bằng cách lấy `visitDate` lớn nhất của bệnh nhân (`groupBy` theo `patientId`) rồi so sánh.
- **Cần nhắc** (`DUE_TODAY`): `revisitDate - 2 ngày <= ngày phòng khám hôm nay <= revisitDate` (so sánh chuỗi `YYYY-MM-DD`, tính theo `CLINIC_TIME_ZONE`, không theo giờ server; D64).
- **Đã hẹn lại (ẩn khỏi cả 2 nhóm):** bệnh nhân có lịch hẹn `BOOKED` từ đầu ngày hôm nay trở đi (D64).
- **Quyền:** `visit.view` hoặc `appointment.manage` (lễ tân, D63), cho cả `GET /api/reminders/revisits/upcoming`.
- **Quá hạn** (`OVERDUE`): `revisitDate < ngày phòng khám hôm nay` và chưa xử lý. `overdueDays` là số ngày đã trôi qua kể từ `revisitDate`.
- Một `Visit` chỉ rơi vào đúng 1 trong 2 nhóm hoặc không nhóm nào (chưa tới ngày nhắc) — `groupForRevisit()` trả `null` cho trường hợp đó.
- Chọn một dòng trong danh sách mở `/visits?visitId=...` để vào đúng lượt khám tạo ra lịch hẹn.

## Phòng chờ và chặng Thu ngân

**Lấy số vãng lai gắn lịch hẹn hôm nay (D62).** `POST /api/clinical/queue` cho bệnh nhân có lịch hẹn `BOOKED` trong ngày phòng khám hôm nay thì gắn lịch sớm nhất vào số (`appointment_id`, lịch → `ARRIVED`, lý do khám lấy từ lịch, ghi `APPOINTMENT_ARRIVED` với `via: WALK_IN`), như bấm "Bệnh nhân đến". Bấm "đến" ở lịch đó sau đó trả lại đúng số.

**Express thu trên phiếu (D53).** Quy trình Express không có cột Chờ thu ngân, nhưng thu được ngay trên trang phiếu khám (nút Thu tiền, Hủy khoản thu ở nhóm Chi phí và thanh toán) và có màn Công nợ (`isVisitPaymentActive`). Các nút này cũng có ở quy trình có chặng Thu ngân. Mẫu Gọn hoặc Đầy đủ tắt chặng Thu ngân thì không thu trong hệ thống.

Phòng chờ hiển thị dạng bảng theo chặng. Express: Chờ khám, Đang khám, Xong. Khi quy trình khám **bật chặng Thu ngân và không phải Express** (mẫu Gọn, Đầy đủ), thêm cột **Chờ thu ngân**: phiếu đã hoàn thành mà chưa có khoản thu hiệu lực. Vị trí bệnh nhân luôn **suy ra** từ số thứ tự, trạng thái phiếu khám và khoản thu, không có cột trạng thái riêng. Một lượt khám có thể có **nhiều khoản thu**: thu đủ, thu một phần (lần đầu phải xác nhận ghi nợ phần còn lại), ghi nợ toàn bộ (0 đồng, bắt buộc lý do), rồi thu nợ nhiều đợt ở màn **Công nợ** (`/debts`, quyền `payment.collect`, chỉ hiện khi bật chặng Thu ngân). Phiếu có khoản thu rời cột Chờ thu ngân; công nợ, đã thu, phải thu đều **tính ra** từ phiếu và các khoản thu. Thu tiền (`visit_payments`) không đụng kho: kho chỉ trừ khi bán thuốc ở Quầy dược. Phiếu đã thu tiền không mở lại hay hủy được cho tới khi hủy khoản thu (có lý do). Mỗi khoản thu có tiền có số phiếu thu (`PTddMMyy-NNN`) và in được tại `/visits/:id/receipt` (chỉ in tiền đã thu; dòng thuốc mua ngoài không có trên phiếu). Đối soát cuối ngày dùng nguồn dữ liệu báo cáo **Thu ngân** (`payments`, quyền `dataset.payment`) với các mẫu hệ thống: đối soát hôm nay theo hình thức và theo người thu, phiếu thu chi tiết, **thực thu theo ngày**; nguồn **Công nợ** (`receivables`) có mẫu Công nợ còn lại. Các mẫu theo phiếu khám gọi là **doanh số** (phiếu hoàn thành), tách với **thực thu** (tiền đã nhận). Tiền thuốc bán ở Quầy dược không nằm trong `visit_payments`; để đối soát quỹ dùng nguồn **Thực thu tổng hợp** (`cash_receipts`, D50: khoản thu phiếu khám > 0 đồng còn hiệu lực cộng phiếu bán thuốc chưa hủy, cột Nguồn thu) với mẫu "Đối soát quỹ hôm nay", và nguồn **Bán thuốc** (`pharmacy_sales`) để xem chi tiết; cả hai cần `dataset.payment`. Chặng Cận lâm sàng xem mục B1; cấp thuốc làm ở màn Quầy dược, không phải một cột của phòng chờ.

## Chặng Cận lâm sàng (B1)

Chạy khi gói có cờ `ALLOW_SUBCLINICAL` (chỉ tắt khi Ecosystem trả rõ `false`) **và** chặng `PARACLINICAL` bật trong Cấu hình quy trình; không thì các API tạo việc mới (chỉ định, bắt đầu, ghi kết quả, thu trước) từ chối. **Dữ liệu cũ vẫn xem và dọn được (D54):** danh sách chỉ định luôn trả các chỉ định đã có (kèm `active`), `paraclinical.view` không cắt theo gói nên vẫn xem và in kết quả cũ; thẻ trên phiếu hiện khi chặng chạy hoặc phiếu đã có chỉ định, ở chế độ chỉ xem khi chặng tắt; hủy chỉ định chưa có kết quả không chặn theo chặng hay gói (chặng tắt thì người có `visit.write` cũng hủy được) để phiếu không bị kẹt. Màn Cấu hình quy trình hỏi xác nhận trước khi tắt chặng nếu còn phiếu nháp có chỉ định mở (`openParaclinicalVisits`). Bác sĩ chỉ định từ danh mục dịch vụ (Cấu hình → Dịch vụ cận lâm sàng, quyền `paraclinical.catalog`), tên và giá chụp lại lúc chỉ định. Kỹ thuật viên hoặc bác sĩ bắt đầu và ghi kết quả (văn bản kèm tệp ảnh/PDF, gắn qua `orderId`); sửa kết quả được khi phiếu còn nháp. **Còn chỉ định ORDERED/IN_PROGRESS thì không hoàn thành được phiếu khám** (409), hủy chỉ định kèm lý do hoặc ghi kết quả để qua; phiếu đã hoàn thành khóa mọi thay đổi chỉ định. Hủy số không xóa phiếu nháp đã có chỉ định. Có in phiếu chỉ định (`/visits/:id/print-orders`, không in giá và kết quả). **Tiền phải thu** của phiếu = phí khám + tiền các chỉ định **chưa hủy** (B2), cộng tiền toa chỉ với toa theo quy trình cũ (`billed_with_visit`; tiền thuốc nay thu ở Quầy dược): công thức một nơi (`visitAmountDue` phía TypeScript, view `visit_amounts` phía SQL), nên phòng chờ, chi tiết phiếu (`paraclinicalAmount`), thu tiền, công nợ, phiếu thu in (thêm dòng từng dịch vụ) và báo cáo cùng một số. Báo cáo: nguồn **Chỉ định cận lâm sàng** (`paraclinical_orders`, quyền `dataset.clinical`) với mẫu theo dịch vụ và thời gian từ chỉ định đến có kết quả; nguồn Phiếu khám có thêm trường Tiền cận lâm sàng. Kho không bị ảnh hưởng.

## Cấu hình hệ thống: Tổ chức và Danh mục chung

Menu **Cấu hình hệ thống** có hai mục con. **Tổ chức**: Thông tin doanh nghiệp, Chi nhánh, Nhân viên, Vai trò (`/settings`, `/settings/branches`, `/settings/staff`, `/settings/roles`). **Danh mục chung**: Dịch vụ cận lâm sàng (`/settings/paraclinical`, quyền `paraclinical.catalog`, chỉ hiện khi chặng Cận lâm sàng đang chạy) và Thuốc và dụng cụ y tế (`/settings/medicines`, quyền `catalog.view`). `/settings/catalogs` chuyển tới tab đầu tiên người dùng được xem. Mục Danh mục chung hiện cho ai có `catalog.view` hoặc (chặng đang chạy và `paraclinical.catalog`).

Bật chặng Cận lâm sàng trong Cấu hình quy trình: phòng khám **chưa nối Ecosystem** (không có gói để hạn chế) bật được; phòng khám đã nối thì cần gói bật rõ ràng cờ `ALLOW_SUBCLINICAL` (thiếu cờ: 403 `ERR_PLAN_UPGRADE_REQUIRED`).

**Phòng chờ và màn kỹ thuật viên (B3).** Khi chặng đang chạy, bảng phòng chờ có thêm cột **Đang cận lâm sàng**: thẻ đang khám còn chỉ định chưa có kết quả (suy ra, không lưu trạng thái); khi mọi chỉ định đã có kết quả hoặc hủy thì thẻ về Đang khám kèm chip "Có kết quả cận lâm sàng". Cột kéo thả được như các cột khác. Còn chỉ định chưa có kết quả thì không hủy số được (hủy chỉ định trước). Màn **Cận lâm sàng** (`/paraclinical`, quyền `paraclinical.perform`, menu chỉ hiện khi chặng chạy) liệt kê chỉ định đang mở theo thứ tự chỉ định, có đồng hồ chờ, bắt đầu và ghi kết quả (văn bản + tệp) ngay tại đó.

**Thu trước tiền cận lâm sàng (B4).** Cấu hình theo từng phòng khám (Cấu hình → Thông tin doanh nghiệp, hiện khi bật cả chặng Cận lâm sàng và Thu ngân, không Express): *Thu một lần ở cuối* (mặc định) hoặc *Thu trước khi thực hiện*. Chọn thu trước thì chỉ định **tạo từ sau đó** (`prepay_required`) phải thu đủ tiền mới bắt đầu hoặc ghi kết quả được. Thu trước đi theo cờ của chỉ định chứ không theo cấu hình hiện tại: đổi về thu ở cuối (hoặc tắt chặng Thu ngân, chuyển Express) thì chỉ định đã mang cờ vẫn thu trước được trên phiếu nháp, không bị kẹt (backend chặn, thẻ trên phiếu và màn kỹ thuật viên hiện "Chưa thu tiền"). Thu trên phiếu còn nháp, ở thẻ Cận lâm sàng hoặc nút "Thu trước" trên bảng phòng chờ; luôn thu đủ phần thiếu, không thu một phần, số phiếu thu riêng ghi rõ "cận lâm sàng thu trước". Khoản thu trước **không** thay quầy thu ngân: phiếu hoàn thành vẫn chờ thu ngân phần còn lại (phí khám, cộng toa nếu theo quy trình cũ), tiền đã thu trước được trừ vào, không thành công nợ; thu trước đã đủ toàn bộ thì ở thẳng Xong. Hủy chỉ định đã thu trước, hủy số, mở lại hoặc hủy phiếu đều bị chặn cho tới khi hủy khoản thu tương ứng.

**Bảng phòng chờ kiểu kanban.** Thẻ chỉ gồm tên bệnh nhân (kèm số thứ tự), nguồn (Lịch hẹn hay Vãng lai) và thời gian chờ, thêm nhãn nhỏ khi cần chú ý (chưa thu trước, kết quả cận lâm sàng). Mọi thao tác nằm trong menu ⋯ của thẻ. Bấm giữ và kéo cả thẻ: kéo lên xuống trong cột để đổi thứ tự; kéo sang cột kề bên khi chuyển chặng đó là một thao tác thật: **Chờ khám → Đang khám** = gọi số, **Đang khám → Chờ khám** = hoàn gọi số (chỉ khi chưa có chỉ định cận lâm sàng), **Chờ thu ngân → Xong** = mở hộp thoại thu tiền. Các chuyển khác (sang cận lâm sàng, hoàn thành phiếu khám, chuyển ngược) suy ra từ dữ liệu nên không kéo thả được, thả vào sẽ báo lý do. Khi kéo, cột hợp lệ sáng viền kèm gợi ý hành động, cột không hợp lệ mờ đi. Mỗi cột thu gọn thành dải dọc (nhớ theo máy).

## Trang phiếu khám và quyền xem theo nhóm dữ liệu (V1)

Phiếu khám mở bằng một **trang riêng** `/visits/[id]` (thay popup chi tiết; `/visits?visitId=…` tự chuyển sang trang này, nút Chỉnh sửa mở form sửa cũ qua `/visits?edit=…`). Trang gom các nhóm: Thông tin chung, Khám và kết luận, Cận lâm sàng (thẻ chỉ định và kết quả), Toa thuốc, Chi phí và thanh toán; cột phải cố định gồm tiến độ (suy ra từ dữ liệu), tóm tắt chi phí và đi tới từng nhóm.

Mỗi nhóm có quyền xem riêng, **server chỉ trả đúng nhóm được xem** (RBAC `enforce`; `off` xem hết như trước, `shadow` xem hết và ghi log nhóm lẽ ra bị che): `visit.view` (mở phiếu, thông tin chung: người bệnh, mã phiếu, ngày khám, trạng thái), `visit.clinical.view` (lý do khám, mô tả bệnh, khám thực thể, chẩn đoán, kết luận, lời dặn, hẹn tái khám, vị trí, tệp chung), `paraclinical.view` (chỉ định và kết quả), `prescription.view` (toa thuốc, tồn kho đã trừ), `billing.view` (phí khám, tổng tiền, thanh toán, các dòng tính tiền). Ai ghi được một nhóm thì mặc nhiên xem được nhóm đó (`visit.write` → khám, toa, cận lâm sàng; `paraclinical.order/perform` → cận lâm sàng; `payment.collect/void` → chi phí; `visit.complete` → toa). Ma trận mặc định: Quản lý và Bác sĩ xem hết; Kỹ thuật viên chỉ thông tin chung và cận lâm sàng (thấy dịch vụ, không thấy giá); Dược sĩ thêm toa (không giá); Thu ngân thêm chi phí và các dòng tính tiền (không chẩn đoán, không toa chi tiết); Lễ tân, Thủ kho không mở phiếu. Phần bị che trả về rỗng kèm `hiddenGroups`, giao diện hiện "Bạn chưa có quyền xem nhóm này". Các nơi đã áp bộ lọc: danh sách và chi tiết phiếu, toa, tồn kho đã trừ, tệp đính kèm, chỉ định (che giá), phòng chờ (che số tiền), lịch sử vị trí cơ thể; các bản in kiểm quyền theo nhóm tương ứng. Chủ phòng khám chỉnh các quyền này trong tab Vai trò.

**Bố cục trang phiếu khám (V1 làm lại và V2).** Trên cùng, giữa trang: thanh **tiến độ** ngang (Khám → Cận lâm sàng → Hoàn thành → Thu ngân, suy ra từ dữ liệu); dưới là tên bệnh nhân và hành động; rồi hàng **thẻ chi phí** (Phí khám, Cận lâm sàng, Toa thuốc, Tổng phải thu, Đã thu, Còn nợ; chỉ khi có quyền xem chi phí); rồi **tab ngang** nhảy tới từng nhóm trên cùng một trang. Chỉ nhóm lớn có viền, các trường chỉ có đường gạch dưới. **Tạo mới và sửa dùng đúng bố cục của trang xem**: nút Chỉnh sửa biến các trường thành ô nhập kiểu gạch dưới (lý do khám, vị trí cơ thể, mô tả bệnh, khám thực thể, chẩn đoán, kết luận, lời dặn, hẹn tái khám, phí khám), nút Lưu ghi bằng `PUT /api/clinical/visits/:id`; toa thuốc, chỉ định cận lâm sàng và tệp đính kèm lưu ngay từng thao tác qua API riêng (thêm thuốc, đổi số lượng, ghi chú, mua ngoài, xóa dòng). `/visits/new` (chọn bệnh nhân, ngày, lý do...) tạo phiếu nháp rồi chuyển thẳng vào chế độ sửa của phiếu đó để chỉ định và kê toa; `/visits?patientId=…` và `/visits?edit=…` tự chuyển sang các trang này. Hoàn thành, mở lại và hủy phiếu làm ngay trên trang (V3, xem dưới).

**Vòng đời phiếu ngay trên trang (V3).** Phiếu nháp có nút **Hoàn thành** (quyền `visit.complete`): hộp thoại xác nhận rồi chốt phiếu và toa (không trừ kho). Phiếu đã hoàn thành có nút **Mở lại** (về nháp để sửa) và **Hủy** (quyền `visit.reopen`); phiếu đã bán thuốc ở quầy dược thì phải hủy các phiếu bán thuốc trước.

**Ghi chú chỉ định (V4).** Hộp thoại chỉ định cận lâm sàng có ô tùy chọn "Ghi chú" (tối đa 500 ký tự, cột `paraclinical_orders.clinical_note`, gửi kèm `clinicalNote` ở `POST /api/clinical/visits/:id/paraclinical-orders`). Đây là phần lâm sàng duy nhất kỹ thuật viên thấy (không có quyền xem chẩn đoán): hiện dưới tên dịch vụ ở thẻ Cận lâm sàng của phiếu, ở màn hình Cận lâm sàng và trên phiếu chỉ định in. Ghi chú đặt lúc chỉ định, muốn đổi thì hủy chỉ định và chỉ định lại.

**Kết quả cận lâm sàng gồm hai phần.** Danh mục dịch vụ có thêm **Mô tả mẫu** (`paraclinical_services.description`, vd siêu âm bụng tổng quát: GAN, TÚI MẬT, LÁCH...). Khi kỹ thuật viên ghi kết quả, hộp thoại có **Mô tả tổn thương** (`paraclinical_orders.result_description`, tùy chọn, mặc định điền sẵn từ mô tả mẫu của dịch vụ, chỉnh lại cho từng bệnh nhân), **Kết luận** (`result_text`, bắt buộc) và tệp đính kèm (ảnh hoặc PDF). Phiếu và màn Cận lâm sàng không còn hiện mã dịch vụ (mã chỉ còn trong danh mục).

**In kết quả cận lâm sàng.** Mỗi chỉ định đã có kết quả có nút in ở thẻ Cận lâm sàng của phiếu, mở `/visits/:id/print-result/:orderId` (quyền `paraclinical.view`). Mẫu giống phiếu in siêu âm: thông tin bệnh nhân, dịch vụ và ghi chú; bảng hai cột (trái là Mô tả tổn thương, phải là ảnh đính kèm của chỉ định); Kết luận; cuối trang một chữ ký **Bác sĩ chuyên khoa** (người ghi hoặc sửa kết quả gần nhất). Thẻ Cận lâm sàng có hai cột **Bác sĩ chuyên khoa** và **Cập nhật gần nhất** lấy từ chính người và thời điểm đó (mỗi lần lưu kết quả ghi đè hai trường này). Phiếu không in chẩn đoán vì người có quyền xem cận lâm sàng có thể không có quyền xem nhóm lâm sàng.

**Bảng Cận lâm sàng trên phiếu.** Các cột: Dịch vụ, Trạng thái, Mô tả tổn thương, Kết luận, Tệp đính kèm (bấm tên tệp mở hộp xem ảnh hoặc PDF ngay trên trang), Bác sĩ chuyên khoa, Giá, Cập nhật gần nhất, thao tác. Kéo mép tiêu đề cột để đổi độ rộng; độ rộng lưu trên trình duyệt (`thclinic.visit-paraclinical.widths`) và bảng rộng cuộn ngang trong thẻ.

## Mẫu in tùy chỉnh theo phòng khám (P1: nhận diện phòng khám)

Phiếu in không còn chữ gắn cứng của một phòng khám. Cấu hình ở **Cấu hình hệ thống → Tổ chức → Mẫu in** (quyền `print.manage`, mặc định Quản lý và chủ phòng khám): **tên in**, khẩu hiệu hoặc chuyên khoa, giờ làm việc, địa chỉ, liên hệ, **nơi ký**, kèm khung xem trước. Lưu ở bảng một dòng `print_identity` (`GET/PUT /api/settings/print`, ghi nhật ký `PRINT_IDENTITY_UPDATED`). Tên in để trống thì dùng tên doanh nghiệp rồi "TH CLINIC"; dòng nào để trống thì không in; nơi ký trống thì chỉ in "Ngày …".

Áp dụng cho cả 5 phiếu: phiếu khám và kết quả cận lâm sàng dùng đầu phiếu căn giữa (`ClinicLetterhead`), đơn thuốc, phiếu chỉ định và phiếu thu dùng đầu phiếu gọn (`PrintBrand`, có thêm một dòng địa chỉ, liên hệ); mã chung ở `src/app/visits/print-header.tsx`, dữ liệu qua `getPrintIdentity`. Hiện là một nhận diện cho cả phòng khám (phiếu khám chưa gắn chi nhánh). Lộ trình tiếp: P2 khối và chữ ký theo loại phiếu, P3 bố cục và kết luận mặc định theo từng dịch vụ cận lâm sàng, P4 phiên bản mẫu, PDF, mã QR.

### P2: logo, trường thông tin và người ký theo loại phiếu

Tab **Mẫu in** có thêm: **Logo** (ảnh JPG, PNG, WebP tối đa 2 MB; `POST/DELETE /api/settings/print/logo`, `GET` cho mọi nhân viên đăng nhập; lưu trong kho tệp, khóa ở `print_identity.logo_key`) và mục **Mẫu theo loại phiếu** cho 5 loại (phiếu khám, kết quả cận lâm sàng, phiếu chỉ định, đơn thuốc, phiếu thu): khổ giấy A4 hoặc A5, cỡ chữ nhỏ, vừa, lớn, **trường thông tin** (bật tắt, đổi thứ tự: họ tên, giới tính, năm sinh, ngày sinh, mã hồ sơ, số điện thoại, địa chỉ, mã phiếu khám, ngày khám, chẩn đoán) và **người ký** (tối đa 4, đổi chức danh in, đổi thứ tự): bác sĩ điều trị (người tạo phiếu khám), bác sĩ chuyên khoa (người ghi kết quả), người thu tiền, người bệnh, người lập phiếu (tài khoản đang in). Mỗi loại phiếu chỉ cho chọn trường và người ký phù hợp (phiếu kết quả và phiếu thu không in chẩn đoán). Có xem trước bằng dữ liệu mẫu và nút khôi phục mặc định.

Cấu hình lưu ở bảng `print_templates` (một dòng cho mỗi loại phiếu, JSON; `GET/PUT/DELETE /api/settings/print/templates`, quyền `print.manage`). Chưa có dòng nghĩa là dùng mặc định trong `src/shared/print-templates.ts`, và cấu hình hỏng cũng rơi về mặc định nên phiếu in không bao giờ vỡ. Các trang in dùng chung `PrintSheet`, `PrintPatientBlock`, `PrintSignatures` (`src/app/visits/print-blocks.tsx`). Nội dung chính của từng phiếu (bảng thuốc, kết quả, tiền...) giữ nguyên; phiếu in lúc đó theo mẫu hiện hành (chưa lưu phiên bản mẫu theo phiếu, việc của P4).

### P3: cấu hình in và kết luận mặc định riêng từng dịch vụ cận lâm sàng

Hộp thoại sửa dịch vụ (Danh mục chung → Dịch vụ cận lâm sàng) có thêm:
- **Kết luận mặc định** (`paraclinical_services.default_conclusion`): điền sẵn ở ô Kết luận khi ghi kết quả mới, kỹ thuật viên sửa được; trống thì dùng câu mặc định chung ở `shared/paraclinical.ts`.
- **Mẫu in kết quả** (`paraclinical_services.print_config`, JSON, xem `shared/paraclinical-print.ts`): **bố cục** (mô tả và ảnh hai cột, mô tả rồi ảnh bên dưới, chỉ văn bản), **tiêu đề phiếu** (trống thì không in dòng tiêu đề), **số ảnh in tối đa** (1 đến 12, trống là in hết), và **người ký riêng** (ghi đè người ký của mẫu "Kết quả cận lâm sàng"; tắt thì theo mẫu chung).

Cấu hình mặc định thì không lưu gì (`null`), dịch vụ theo mẫu chung. Cấu hình hỏng trong DB thì phiếu in rơi về mặc định. Phiếu kết quả (`/visits/:id/print-result/:orderId`) đọc cấu hình của dịch vụ lúc in. Chưa có bố cục "bảng chỉ số" cho xét nghiệm (tên, kết quả, khoảng tham chiếu, đơn vị): cần thêm cấu trúc chỉ số cho dịch vụ nên tách thành bước riêng khi phòng khám cần.

### P4: phiên bản mẫu, mã QR, tải PDF

- **Phiên bản mẫu theo thời điểm phát hành.** Mỗi lần lưu hoặc khôi phục mẫu một loại phiếu (`print_template_versions`) và mỗi lần lưu nhận diện hay đổi, xóa logo (`print_identity_versions`) ghi thêm một phiên bản (chỉ thêm, không sửa). Phiếu đã phát hành in lại theo phiên bản có hiệu lực **lúc phát hành**, nên đổi mẫu hay địa chỉ sau đó không làm phiếu cũ in khác. Thời điểm phát hành: phiếu thu là lúc thu tiền; các phiếu còn lại là lần hoàn thành phiếu khám gần nhất (sự kiện `VISIT_COMPLETED`); phiếu khám còn nháp chưa phát hành nên in theo mẫu hiện hành (`visitIssuedAt`, `getPrintTemplate(.., at)`, `getPrintIdentity(.., at)`). Chưa có phiên bản nào lúc đó thì dùng mặc định (nhận diện thì chỉ có tên doanh nghiệp); cấu hình có từ trước khi có lịch sử là phiên bản 1 áp cho mọi phiếu cũ. Tệp logo cũ được giữ lại để phiếu cũ in đúng logo (`GET /api/settings/print/logo?ver=<id phiên bản>`). Giới hạn: cấu hình in riêng của từng dịch vụ cận lâm sàng (P3) chưa có phiên bản, áp theo cấu hình hiện hành.
- **Mã QR.** Mỗi mẫu có công tắc "In mã QR theo mã phiếu", in ở góc phải đầu phiếu (mã phiếu khám; phiếu thu là mã phiếu thu), sinh bằng thư viện `qrcode` dạng SVG. Nội dung QR chỉ là chuỗi mã để quét tra cứu tại quầy, chưa có liên kết xác thực công khai.
- **Tải PDF.** Mọi trang in có nút "Tải PDF": dựng phiếu thành PDF ngay trên trình duyệt (`jspdf` và `html2canvas-pro`, tải khi bấm) theo khổ giấy của mẫu, tên file lấy từ tiêu đề trang. Chữ trong PDF là ảnh chụp nên không chọn hay tìm kiếm được; muốn PDF chữ thật thì dùng "In" rồi chọn lưu PDF.

## Màn Cận lâm sàng: tìm kiếm, lọc, Kanban và danh sách

Màn **Cận lâm sàng** (kỹ thuật viên, quyền `paraclinical.perform`) có hai chế độ chuyển bằng công tắc **Bảng** và **Danh sách**, dùng chung một bộ tìm kiếm và lọc của nút tìm kiếm cạnh chuông: tìm theo bệnh nhân, mã hồ sơ, mã phiếu khám, dịch vụ; lọc theo **trạng thái** (chờ thực hiện, đang thực hiện, có kết quả, đã hủy), **dịch vụ** và **chưa thu tiền**. Dữ liệu từ `GET /api/clinical/paraclinical/queue`: chỉ định đang mở của phiếu khám nháp (cũ trước, bỏ số đã hủy) cộng chỉ định **có kết quả hoặc đã hủy trong ngày hôm nay**, kèm mã phiếu khám, ngày khám, bác sĩ chỉ định, bác sĩ chuyên khoa, giờ cập nhật và kết luận.
- **Bảng (Kanban):** 4 cột theo trạng thái, mỗi thẻ có các thao tác bắt đầu, ghi hoặc sửa kết quả, mở phiếu khám (chuyển trạng thái bằng thao tác, không kéo thả).
- **Danh sách:** chọn cột hiển thị bằng biểu tượng ở cột cuối, kéo mép tiêu đề đổi độ rộng; lưu trên trình duyệt (`thclinic.paraclinical-list.*`). Các cột: Số, Bệnh nhân, Mã hồ sơ, Mã phiếu khám, Ngày khám, Dịch vụ, Giờ chỉ định, Đã chờ, Bác sĩ chỉ định, Trạng thái, Bác sĩ chuyên khoa, Cập nhật gần nhất, Kết luận (các cột ít dùng ẩn sẵn; ghi chú chỉ định hiện ngay dưới tên dịch vụ).

**Quay lại đúng trang đã mở phiếu khám.** Liên kết mở phiếu khám từ Phòng chờ, Cận lâm sàng và thông báo tái khám ở trang chủ kèm `?from=<đường dẫn trang>`; nút quay lại trên `/visits/[id]` ghi đúng tên trang đó (Cận lâm sàng, Phòng chờ, Công nợ, Lịch hẹn, Bệnh nhân, Trang chủ) và trở về đó; không có `from` hoặc giá trị lạ thì về danh sách phiếu khám (`shared/visit-back.ts`, chỉ nhận các trang trong danh sách cho phép). Công tắc Bảng và Danh sách của hai màn dùng tab gạch chân như màn Tồn kho.

## Đơn thuốc quốc gia: S1 (nền cấu hình)

Đặc tả kết nối: `tai_lieu_tich_hop_don_thuoc_quoc_gia.md`; kế hoạch: `_bmad-output/planning-artifacts/plan-giai-doan-1-chuan-hoa-du-lieu-don-thuoc-quoc-gia.md`.

- **Cấu hình cơ sở nằm trong Thông tin doanh nghiệp** (Cấu hình hệ thống → Tổ chức → Thông tin doanh nghiệp, loại hình Phòng khám): **mã bảo hiểm cơ sở KCB** (đúng 5 ký tự chữ hoặc số, là 5 ký tự đầu của mã đơn thuốc 14 ký tự), **mã liên thông cơ sở** và công tắc **Đơn thuốc quốc gia**, cùng nút Lưu với tên doanh nghiệp. Sửa cần quyền `org.manage` (như tên doanh nghiệp, mặc định chỉ chủ phòng khám). Chỉ bật được khi đủ hai mã (kiểm tra ở ứng dụng và ràng buộc DB). Lưu ở bảng một dòng `national_rx_settings` qua `PUT /api/settings` (phần `nationalRx`; mã sai thì không lưu phần nào), nhật ký `NATIONAL_RX_SETTINGS_UPDATED`; `isNationalRxEnabled` là cổng cho mọi tính năng đơn thuốc quốc gia, tắt thì hệ thống chạy như cũ. Mật khẩu và token đăng nhập quốc gia **chưa lưu** (thuộc bước kết nối).
- **Hồ sơ hành nghề nằm ở Nhân viên, chỉ cho tài khoản có vai trò Bác sĩ** (biểu tượng Hồ sơ hành nghề, quyền `staff.manage`): **số chứng chỉ hành nghề**, **mã liên thông bác sĩ** (duy nhất toàn hệ thống), chuyên khoa; cột `doctor_accounts.practice_license_no`, `national_rx_code`, `specialty`; `PATCH /api/accounts/:id` với `profile` (nhật ký `account.update_profile`, từ chối tài khoản không có vai trò Bác sĩ). Thông tin doanh nghiệp hiện số bác sĩ đã đủ hồ sơ và tên người còn thiếu.

## Đơn thuốc quốc gia: S2 (dữ liệu bệnh nhân và cân nặng)

- **Bệnh nhân** có thêm (form Sửa hồ sơ bệnh nhân, nhóm "Định danh và bảo hiểm" và "Người giám hộ"): **CCCD** đúng 12 chữ số; **mã định danh y tế** 10 ký tự chữ hoặc số; **số thẻ BHYT** gồm 10 chữ số (thẻ mới, trùng mã số BHXH) hoặc 15 ký tự (thẻ cũ: mã đối tượng 2 chữ, mức hưởng 1 số từ 1 đến 5, mã tỉnh 2 số, 10 số BHXH), nhập có khoảng trắng hoặc gạch vẫn được và tự chuẩn hóa chữ hoa; **người giám hộ** (họ tên, số điện thoại, địa chỉ). Quy tắc ở `shared/patient-identifiers.ts`. Khi sửa hồ sơ mà client không gửi các trường này (client cũ, app mobile) thì **giữ nguyên**; gửi `null` hoặc chuỗi trống là xóa. Số BHXH 10 chữ số dùng cho đặc tả quốc gia là chính số thẻ mới hoặc 10 ký tự cuối của thẻ cũ (`socialInsuranceCode`, cần xác nhận với Cục vì tài liệu ghi 10 ký tự nhưng ví dụ 15).
- **Cân nặng** theo từng lần khám (`clinical_visits.weight_kg`, kg một chữ số thập phân, 0,1 đến 500, chấp nhận dấu phẩy), nhập ở tab Khám và kết luận của trang phiếu khám; thuộc nhóm lâm sàng nên người không có quyền xem nhóm này không thấy.
- **Chặn kê đơn khi thiếu dữ liệu (chỉ khi bật Đơn thuốc quốc gia):** bệnh nhân **chưa có ngày sinh đầy đủ** (chỉ có năm sinh hoặc chưa nhập) thì không thêm được thuốc vào toa và không hoàn thành được phiếu có toa; bệnh nhân **dưới 72 tháng tuổi** phải có họ tên và số điện thoại người giám hộ. Trang phiếu khám hiện cảnh báo kèm liên kết mở hồ sơ bệnh nhân và khóa nút Thêm thuốc; API trả 409 với cùng nội dung. Phiếu không có dòng thuốc vẫn hoàn thành bình thường; tính năng tắt thì không chặn gì (`national-rx/prescribable.ts`).

## Đơn thuốc quốc gia: S3 (hình thức điều trị và chẩn đoán ICD-10)

- **Hình thức điều trị** (`treatment_forms`, nạp sẵn 13 mã `01` đến `13` theo danh mục MA_LOAI_KCB): bật tắt từng mã ở **Cấu hình hệ thống → Danh mục chung → Chẩn đoán và hình thức điều trị** (quyền `catalog.manage`); mặc định bật 01, 02, 05, 07, 08 (ngoại trú). Phiếu khám chọn được ở tab Khám và kết luận (`clinical_visits.treatment_form`); mã đang tắt không chọn mới được (400), phiếu đã lưu giữ mã cũ dù mã đó bị tắt sau này. `GET /api/catalogs/treatment-forms` (`?all=1` cần `catalog.manage`), `PATCH /api/catalogs/treatment-forms/:code`.
- **ICD-10:** bảng `icd10_chapters` (22 chương, nạp sẵn) và `icd10_codes` (mã bệnh, **chưa có dữ liệu cho tới khi nhập**). Nhập danh mục mã bệnh bằng **file CSV UTF-8** (cột mã và tên bệnh, có hoặc không có dòng tiêu đề, phân cách phẩy, chấm phẩy hoặc tab) ở trang trên (`POST /api/catalogs/icd10/import`, quyền `catalog.manage`): mã chuẩn hóa chữ hoa, gán chương theo dải mã, mã đã có thì cập nhật tên, dòng sai bị bỏ qua và báo lý do. Tìm mã theo đầu mã rồi theo tên: `GET /api/catalogs/icd10?search=`. Excel cần lưu thành CSV UTF-8 trước khi nhập.
- **Chẩn đoán nhiều dòng của phiếu khám** (`visit_diagnoses`: mã, tên, kết luận; dòng đầu là chẩn đoán chính; tối đa 20, không trùng mã): chọn từ danh mục khi đã nhập, hoặc nhập tay mã đúng dạng ICD-10 kèm tên bệnh khi chưa có danh mục. Phiếu lưu **bản sao mã và tên** lúc chọn nên danh mục đổi sau không làm phiếu cũ đổi. Sửa phiếu thay toàn bộ danh sách; không gửi `diagnoses` thì giữ nguyên. Cột chẩn đoán dạng văn bản cũ vẫn giữ (đổi nhãn thành "Chẩn đoán (văn bản)") và vẫn là phần in trên phiếu khám; nhóm lâm sàng nên người không có quyền xem sẽ không thấy chẩn đoán ICD và hình thức điều trị.


## Đơn thuốc quốc gia: S4 (danh mục thuốc)

- Thuốc có thêm 7 trường: số đăng ký lưu hành (SĐK, dạng `VD-12345-19`, chuẩn hóa chữ hoa), hoạt chất, hàm lượng, dạng bào chế, nhóm kê đơn (`c` thường, `h` hướng thần, `n` gây nghiện, `y` YHCT; mặc định `c`), đơn vị kê đơn, đường dùng. Dụng cụ y tế không bắt buộc các trường này.
- "Thiếu dữ liệu" = thuốc (không phải dụng cụ y tế) thiếu SĐK, hoạt chất hoặc đơn vị kê đơn (`medicineNationalGaps`, `src/shared/medicine-national.ts`). Danh mục có bộ lọc và bộ đếm thuốc còn thiếu.
- Sửa thuốc theo mẫu partial: thiếu key = giữ nguyên, `null`/`""` = xóa, để client cũ không xóa nhầm.
- Nhập hàng loạt (bổ sung SĐK, hoạt chất, hàm lượng, dạng bào chế, nhóm kê đơn, đơn vị kê đơn, đường dùng cho thuốc đang có): dùng "Nhập Excel" của danh mục thuốc (có file mẫu, xem trước, ghi đè dòng trùng). File chỉ cần một cột nhận ra thuốc (Mã thuốc, Barcode hoặc Tên) cùng các cột cần đổi; ô trống giữ nguyên. Tên, Đơn vị, Giá chỉ bắt buộc với thuốc mới. Đã bỏ API nhập CSV riêng `national-data/import`.
- Chưa xác minh: `ma_thuoc` của đặc tả quốc gia có đúng là SĐK hay không; chưa có nguồn nạp danh mục dược quốc gia.

## Đơn thuốc quốc gia: S5 (liều có cấu trúc và mã đơn)

- Dòng toa có thêm `dosePerTime` (liều mỗi lần, tối đa 2 chữ số thập phân, cho phép liều lẻ như 0.5), `timesPerDay` (1 đến 24), `days` (1 đến 365). Cả ba nullable và theo quy ước partial: thiếu key = giữ nguyên, `null` hoặc `""` = xóa. Cách dùng bằng chữ vẫn là `notes`.
- `quantityBase` vẫn là nguồn duy nhất để trừ kho và tính tiền; liều chỉ để nhập liệu. Form toa (chỉ khi cờ quốc gia bật) có cột "Liều dùng" và gợi ý số lượng = tổng liều làm tròn lên (`src/shared/national-prescription.ts`). Số lượng dòng toa đếm theo đơn vị nhỏ nhất; hệ số quy đổi của thuốc chỉ để tính giá, không tham gia, bác sĩ bấm "áp dụng" mới đổi số lượng.
- Mã đơn 14 ký tự `xxxxxyyyyyyy-z` = mã bảo hiểm cơ sở (5) + 7 chữ số ngẫu nhiên + nhóm kê đơn (c/h/n/y của thuốc). Cấp trong transaction hoàn thành phiếu (`issueNationalPrescriptionCodes`), mỗi nhóm có thuốc một mã, gồm cả dòng "mua ngoài", bảng `national_prescriptions`. Cờ tắt hoặc thiếu mã cơ sở thì không cấp.
- Mở lại hoặc hủy phiếu: mã còn hiệu lực chuyển `VOID` (giữ để truy vết, không cấp lại); hoàn thành lại cấp mã mới. Có audit `NATIONAL_PRESCRIPTION_CODES_ISSUED`/`_VOIDED`.
- Giả định chưa xác minh với Cục: 7 ký tự ngẫu nhiên là chữ số; chưa biết API sửa/hủy đơn đã gửi nên mở lại = hủy mã cũ + cấp mã mới.

## Đơn thuốc quốc gia: S6 (sẵn sàng gửi và payload xem trước)

- `buildNationalPrescriptionPayloads` (`src/shared/national-prescription-payload.ts`, hàm thuần) dựng payload `gui-don-thuoc` theo đặc tả 27 trường, mỗi nhóm kê đơn một đơn, và trả danh sách lỗi thiếu dữ liệu (thuốc, bệnh nhân, bác sĩ, cơ sở, chẩn đoán, hình thức điều trị, người giám hộ, độ dài trường). `signature` luôn `null` (chờ chữ ký số, giai đoạn 2); không gọi mạng.
- Ánh xạ cần lưu ý: `ma_thuoc` = số đăng ký lưu hành (giả định, chưa xác nhận với Cục); `biet_duoc` = hoạt chất + hàm lượng; `so_luong` = số lượng dòng toa (đơn vị nhỏ nhất, cũng là đơn vị kê đơn), không nhân hệ số quy đổi; `cach_dung` = liều có cấu trúc + ghi chú; `hinh_thuc_dieu_tri` chỉ cho loại c (lấy mã danh mục làm số); loại h/n/y dựng một đợt dùng thuốc từ ngày khám đến số ngày dùng lớn nhất (`so_thang_thuoc` cho loại y = làm tròn lên số ngày / 30); `ma_so_the_bao_hiem_y_te` = 10 ký tự cuối của số thẻ; `ngay_gio_ke_don` theo giờ phòng khám.
- API `GET /api/clinical/visits/:id/national-prescription` (quyền `prescription.view`, vì có dữ liệu bệnh nhân) trả `{ enabled, orders[] }`; cờ tắt thì không dựng. Tab Toa thuốc của phiếu khám hiện khối "Sẵn sàng gửi" từng đơn và nút "Xem nội dung gửi" (JSON chỉ đọc).
- Báo cáo thiếu dữ liệu ở Thông tin doanh nghiệp: số thuốc thiếu SĐK/hoạt chất/đơn vị kê, bệnh nhân chưa có ngày sinh đầy đủ, trẻ dưới 72 tháng chưa có người giám hộ (`getNationalRxDataGaps`).
- Mã đăng ký tạm (`TAM-...`): đã bỏ nút "Gán mã tạm" và API `national-data/temp-registration` (29/11/2026). Thuốc còn mang mã `TAM-` từ trước vẫn bị tính là thiếu dữ liệu cho tới khi thay bằng SĐK thật.
- `hinh_thuc_dieu_tri` lấy mã danh mục hình thức điều trị (chuỗi `01` đến `13`) đổi thành số (`1` đến `13`).

## Gợi ý hồ sơ gần giống khi tạo bệnh nhân

- Khi tạo hồ sơ mới, gõ họ tên (hoặc ngày sinh, SĐT, CCCD/mã định danh y tế/số thẻ BHYT) thì popup hiện danh sách hồ sơ giống ngay dưới ô họ tên (`GET /api/clinical/patients/suggest`, quyền `patient.manage`). Chọn một dòng để mở hồ sơ đó thay vì tạo trùng; "Tạo mới, là người khác" để tắt gợi ý.
- Chấm điểm ở `src/shared/patient-similarity.ts`: tên không dấu/hoa thường, ngày sinh, SĐT, giấy tờ (trùng giấy tờ là tín hiệu mạnh nhất). Gợi ý hiện thành dòng chữ ngay dưới ô họ tên: họ tên - giới tính - tuổi - số điện thoại đầy đủ (người gọi API đã có quyền tạo bệnh nhân), tối đa 6 dòng.
- So khớp chạy trong bộ nhớ trên hồ sơ đang hoạt động (chưa có chỉ mục tìm tên không dấu). Nếu số hồ sơ lên hàng chục nghìn thì cần thêm cột tên đã bỏ dấu hoặc `unaccent`.
- Phát hiện trùng lúc lưu (`findDuplicateCandidates`) mở rộng: trùng giấy tờ định danh, hoặc họ tên + SĐT, hoặc họ tên + ngày sinh (không còn bắt buộc có SĐT).
- Tạo nhanh hồ sơ ngay ở chỗ lấy số thứ tự (Phòng chờ) và đặt lịch hẹn: khi tìm không thấy bệnh nhân, ô chọn có liên kết "+ Thêm mới" (chỉ người có quyền `patient.manage`) mở form rút gọn (họ tên, giới tính, SĐT, ngày sinh) tại `src/app/components/quick-patient-modal.tsx`. Tạo xong tự chọn hồ sơ vừa tạo; vẫn có gợi ý hồ sơ trùng dưới ô họ tên và server vẫn kiểm tra trùng khi lưu (chọn hồ sơ cũ hoặc xác nhận vẫn tạo mới). Địa chỉ, giấy tờ, người giám hộ bổ sung sau ở màn Bệnh nhân.

## Liều dùng chi tiết: lịch theo buổi, bữa ăn, khi cần

- Dòng toa có hai cách khai báo liều (một nguồn duy nhất, không lưu song song): **liều đều** (`dosePerTime` × `timesPerDay` × `days`) hoặc **lịch theo buổi** (`doseSchedule`: tối đa 4 buổi sáng/trưa/chiều/tối, mỗi buổi một liều, nhân với `days`). Có lịch thì liều đều bị xóa (CHECK ở DB), nhập lại liều đều thì lịch bị xóa. Thiếu key khi sửa = giữ nguyên.
- `mealRelation` (BEFORE/AFTER/WITH/FASTING/BEDTIME: trước ăn, sau ăn, trong bữa ăn, lúc đói, trước khi ngủ) và `asNeeded` (khi cần). Dòng khi cần không tự tính số lượng.
- Sửa liều, lịch hoặc số ngày thì số lượng tự bằng tổng liều ngày × ngày (làm tròn lên, `suggestQuantityForLine`), bác sĩ vẫn sửa tay được. Số lượng vẫn là nguồn để trừ kho và tính tiền.
- Câu cách dùng sinh bởi `describeDose` (`src/shared/national-prescription.ts`), ví dụ "Uống sáng 1 viên, chiều 2 viên, sau ăn, trong 5 ngày", đưa vào `cach_dung` của đơn quốc gia, kèm ghi chú tự do, và in ở cột "Cách dùng" của toa.
- Giai đoạn này chỉ cho thuốc đếm theo đơn vị rời (viên, gói...); thuốc tính liều theo ml hay giọt (siro, nhỏ mắt, bôi) bác sĩ tự nhập số lượng và ghi chú.

## Quầy dược (bán thuốc theo toa)

- **Quy trình:** bác sĩ hoàn thành phiếu khám (không trừ kho, không tính tiền thuốc). Bệnh nhân quyết định mua thuốc nào tại phòng khám thì ra **Quầy dược** (menu `/pharmacy`, quyền `pharmacy.dispense`, cho Quản lý và Dược sĩ, thuộc gói có tính năng kho). Dược sĩ chọn phiếu, nhập số lượng mua từng dòng (0 là không mua, mua một phần được, quay lại mua tiếp được), xem trước lô FEFO và thành tiền, chọn hình thức thanh toán, rồi bấm "Xuất kho và thu tiền".
- **Dữ liệu:** `pharmacy_sales` (mã `BT<ddMMyy>-<NNN>`, hình thức thanh toán, người bán, trạng thái ACTIVE/VOID) và `pharmacy_sale_lines` (dòng toa, số lượng, đơn giá chụp lại, `allocations` các lô/vị trí đã xuất). Tổng tiền = Σ số lượng × đơn giá, không lưu. Số lượng còn lại của dòng toa = số kê − Σ số lượng ở phiếu bán ACTIVE.
- **API** (`src/server/pharmacy/`): `GET /api/pharmacy/queue` (phiếu khám đã hoàn thành còn thuốc chưa bán), `GET /api/pharmacy/visits/:id` (toa, đã bán, còn lại, lịch sử bán), `POST /api/pharmacy/preview`, `GET|POST /api/pharmacy/sales` (POST cần header `Idempotency-Key`), `POST /api/pharmacy/sales/:id/void` (lý do bắt buộc).
- **Bán thuốc** chạy trong một transaction Serializable: khóa toa, kiểm tra còn lại và tồn kho (thiếu ở bất kỳ dòng nào thì không ghi gì), ghi ledger `XUAT` qua `postLedgerEntryInTransaction`, tạo phiếu bán và dòng kèm kết quả phân bổ. Chỉ bán được toa của phiếu `CONFIRMED` và `billed_with_visit = false`.
- **Hủy phiếu bán** hoàn kho bằng bút toán `NHAP` mới đúng lô/vị trí đã xuất qua `postLedgerEntryInTransaction` (`restock`), bỏ qua kiểm tra thuốc/vị trí còn hoạt động (giống hoàn kho khi hủy phiếu khám); header `Idempotency-Key` tùy chọn: gửi lại cùng khóa và lý do thì trả kết quả hủy cũ; hoàn tiền cho bệnh nhân làm ngoài hệ thống, lý do được lưu. Mở lại hoặc hủy phiếu khám bị chặn khi còn phiếu bán ACTIVE.
- **Tiền thuốc không nằm trong tiền phải thu của phiếu khám** (`visitAmountDue`, view `visit_amounts`, `billedPrescriptionAmount`) trừ toa theo quy trình cũ (`prescriptions.billed_with_visit = true`, đặt cho phiếu đã hoàn thành hoặc hủy lúc chuyển đổi). Phiếu cũ giữ nguyên bút toán kho và tiền; mở lại hoặc hủy phiếu cũ vẫn hoàn kho theo kết quả phân bổ cũ rồi toa trở thành toa mới.
- **Chọn lô tại quầy:** xem trước đề xuất lô theo FEFO; dược sĩ sửa được phân bổ (`allocations`), nhưng chỉ trong các lô hợp lệ (còn hạn, thuốc và vị trí đang hoạt động, đủ tồn) và tổng từng dòng phải bằng số lượng bán.
- **Hủy phiếu bán** cần quyền riêng `pharmacy.void` (D51, mặc định chỉ Quản lý và chủ phòng khám); màn Quầy dược ẩn nút hủy với người không có quyền.
- **Báo cáo:** nguồn Bán thuốc và Thực thu tổng hợp (D50), xem mục Phòng chờ và chặng Thu ngân.
- Chưa làm: in phiếu bán thuốc, ghi nợ tiền thuốc.
