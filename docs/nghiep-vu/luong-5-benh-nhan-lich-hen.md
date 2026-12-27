# Luồng 5: Bệnh nhân, lịch hẹn, nhắc tái khám, mẫu in

**Người đọc:** BA, PO, QA, người mới vào dự án.
**Phạm vi:** các quy trình C1 (hồ sơ bệnh nhân), C2 (lịch hẹn), C8 (nhắc tái khám), C9 (in và mẫu in) trong bản đồ nghiệp vụ
(`EcosystemClinic/docs/nghiep-vu/ban-do-nghiep-vu.md`). Phòng chờ, phiếu khám, thu tiền nằm ở
[luồng 1](luong-1-tiep-don-kham-thu-tien-quay-duoc.md); ở đây chỉ nhắc chỗ lịch hẹn nối vào phòng chờ.
**Nguồn:** code nhánh `main` của `clinic_official` ngày 2026-12-28. Khi tài liệu cũ nói khác, tài liệu này theo code.
**Thuật ngữ:** theo `EcosystemClinic/docs/nghiep-vu/thuat-ngu-va-vai-tro.md`.

Tài liệu kỹ thuật: [../clinical.md](../clinical.md) (Hồ sơ bệnh nhân, Nhắc lịch tái khám, Mẫu in P1–P4, Gợi ý hồ sơ gần giống),
`_bmad-output/planning-artifacts/lich-hen-va-phong-cho.md` (thiết kế lịch hẹn).

## Mục đích

- Mỗi bệnh nhân có **một** hồ sơ dùng chung cho mọi chi nhánh, mọi lượt khám. Hệ thống giúp tránh tạo trùng.
- Lễ tân đặt lịch hẹn trước; bệnh nhân đến thì lịch hẹn thành số thứ tự trong phòng chờ.
- Bác sĩ ghi ngày tái khám trên phiếu; hệ thống nhắc khi gần tới ngày và khi bệnh nhân quá hẹn chưa quay lại.
- Mỗi phòng khám tự đặt nhận diện và mẫu in cho 5 loại phiếu.

## Vai trò

| Vai trò | Quyền mặc định liên quan | Làm gì |
|---|---|---|
| Chủ phòng khám, Quản lý | mọi quyền dưới đây, `print.manage` | Mọi việc; cấu hình mẫu in |
| Lễ tân | `patient.view`, `patient.manage`, `appointment.view`, `appointment.manage`, `queue.*` | Tạo, sửa hồ sơ; đặt, đổi, hủy lịch hẹn; ghi nhận đến, vắng |
| Bác sĩ | `patient.view`, `appointment.view`, `visit.*`, `prescription.view` | Xem hồ sơ, lịch hẹn; ghi ngày tái khám trên phiếu; thấy nhắc tái khám; in phiếu khám, toa |
| Thu ngân | `patient.view`, `billing.view` | Xem hồ sơ; in phiếu thu |
| Kỹ thuật viên | `patient.view`, `paraclinical.view` | Xem hồ sơ; in phiếu chỉ định, kết quả |

- `patient.manage`: tạo, sửa hồ sơ, gợi ý hồ sơ gần giống. `appointment.manage`: đặt, sửa, hủy lịch, ghi nhận đến, vắng.
- Nhắc tái khám (chuông thông báo, trang chủ, ô "Tái khám sắp tới" ở màn Lịch hẹn) cần `visit.view` **hoặc** `appointment.manage`,
  nên Lễ tân thấy được ([D63](../../../EcosystemClinic/docs/adr/D63-le-tan-xem-nhac-tai-kham.md)). Người không có `visit.view` bấm vào nhắc thì sang màn Lịch hẹn, không mở phiếu khám.
- Mẫu in cần `print.manage`. Mỗi trang in cần quyền xem dữ liệu của phiếu đó (bảng ở mục C9).

## Quy tắc xuyên suốt

- Ngày, "hôm nay" tính theo giờ phòng khám (Việt Nam), không theo giờ máy chủ.
- Không xóa hồ sơ, không xóa lịch hẹn. Hồ sơ lỡ tạo trùng hoặc nhập nhầm thì **ngừng** ([D65](../../../EcosystemClinic/docs/adr/D65-ngung-ho-so-benh-nhan.md), mục C1). Hồ sơ đã ngừng không hiện
  trong tìm kiếm, gợi ý, so trùng, không đặt lịch, không lấy số được, và không được nhắc tái khám.
- Tạo hồ sơ, tạo lịch hẹn có khóa chống ghi trùng: bấm hai lần hay mạng chập chờn không sinh hai bản.
- Mọi thao tác ghi nhật ký (audit): `PATIENT_CREATED/UPDATED`, `APPOINTMENT_CREATED/UPDATED/CANCELLED/ARRIVED/NO_SHOW`,
  `PRINT_IDENTITY_UPDATED`...

## C1. Hồ sơ bệnh nhân

**Điều kiện trước:** người dùng có `patient.manage`.

**Các bước:** Bệnh nhân → **Thêm mới** (hoặc "+ Thêm mới" ngay ở ô chọn bệnh nhân khi lấy số, đặt lịch: form rút gọn họ tên, giới
tính, số điện thoại, ngày sinh).

1. Nhập họ tên, giới tính, ngày sinh, số điện thoại, địa chỉ (tỉnh, xã theo danh mục hành chính), ghi chú; giấy tờ (CCCD, mã định
   danh y tế, số thẻ BHYT); người giám hộ.
2. Trong lúc gõ, hệ thống **gợi ý hồ sơ gần giống** ngay dưới ô họ tên (tối đa 6): họ tên, giới tính, tuổi, số điện thoại, lần khám
   gần nhất. Chọn một dòng để mở hồ sơ cũ thay vì tạo mới.
3. **Lưu.** Nếu có hồ sơ trùng, hệ thống hiện danh sách và không lưu. Người dùng mở hồ sơ cũ, hoặc bấm **Tôi xác nhận vẫn tạo hồ sơ
   mới** rồi lưu lại.

**Quy tắc:**

- Mã hồ sơ `BNyyMMdd-NNN`, cấp theo ngày tạo.
- Họ tên bắt buộc. Ngày sinh không ở tương lai. Chỉ nhập ngày sinh **hoặc** năm sinh (năm sinh là dữ liệu cũ từ AppSheet, giao diện
  không cho nhập nhưng vẫn giữ).
- CCCD đúng 12 chữ số; mã định danh y tế 10 ký tự chữ hoặc số; thẻ BHYT 10 chữ số (thẻ mới) hoặc 15 ký tự (thẻ cũ).
- Số điện thoại không kiểm tra định dạng; hệ thống lưu nguyên văn và một bản chuẩn hóa (`0…`, `84…`, `+84…` coi là một) để tìm và
  so trùng.
- **Hồ sơ trùng** (lúc lưu) là hồ sơ đang hoạt động: trùng một giấy tờ; hoặc họ tên giống hay chứa nhau **và** trùng số điện thoại
  hoặc ngày sinh. Hệ thống không tự gộp hồ sơ.
- **Sửa hồ sơ** chỉ kiểm tra trùng khi đổi thông tin nhận diện (họ tên, số điện thoại, ngày sinh, giấy tờ). Trùng thì hiện danh sách;
  bấm **Tôi xác nhận đây là người khác, vẫn lưu** để lưu. Sửa địa chỉ, ghi chú, người giám hộ không bị chặn.
- Tìm hồ sơ theo mã, họ tên (có dấu, không phân biệt hoa thường), số điện thoại (mọi biến thể đầu số). Lọc theo giới tính, có hay
  chưa có số điện thoại.
- Nhập hàng loạt từ file: từng dòng chọn tạo mới, ghi đè hồ sơ trùng, hoặc bỏ qua.
- **Ngừng hồ sơ** ([D65](../../../EcosystemClinic/docs/adr/D65-ngung-ho-so-benh-nhan.md)): mở hồ sơ → **Ngừng hồ sơ** → nhập lý do (ít nhất 3 ký tự). Không ngừng được khi hồ sơ còn phiếu khám nháp
  hoặc lịch hẹn Đã đặt từ hôm nay: xử lý những việc đó trước. Danh sách mặc định chỉ hiện hồ sơ đang dùng; lọc **Đã ngừng** để tìm
  lại, mở hồ sơ → **Dùng lại hồ sơ**. Lịch sử khám giữ nguyên. Chưa có gộp hai hồ sơ.

**Ngoại lệ:**

- Cùng khóa tạo nhưng dữ liệu khác: báo xung đột, không tạo.
- Gợi ý hồ sơ chạy trên toàn bộ hồ sơ đang hoạt động trong bộ nhớ: đủ nhanh ở quy mô một phòng khám, cần chỉ mục khi lên hàng chục
  nghìn hồ sơ.

## C2. Lịch hẹn

**Điều kiện trước:** hồ sơ bệnh nhân đang hoạt động; người dùng có `appointment.manage`.

**Các bước:** Lịch hẹn → chọn ô giờ trên lịch (hoặc **Thêm mới**, hoặc từ dòng "Tái khám sắp tới") → chọn bệnh nhân, giờ, thời
lượng, lý do → **Lưu**.

| Thao tác | Điều kiện | Kết quả |
|---|---|---|
| Đặt lịch | Giờ hẹn trong vòng 2 năm tới; thời lượng 5–480 phút (mặc định 30) | Đã đặt. Mã `LHddMMyy-NNN` theo ngày của giờ hẹn |
| Sửa | Lịch đang Đã đặt; không đổi bệnh nhân (muốn đổi thì hủy, đặt mới) | Giữ mã cũ, kể cả khi dời sang ngày khác |
| Hủy | Lịch đang Đã đặt; lý do ít nhất 3 ký tự | Đã hủy |
| Bệnh nhân đến | Lịch đang Đã đặt, giờ hẹn là **hôm nay**, bệnh nhân chưa có số hôm nay | Đã đến; cấp số thứ tự và tạo phiếu khám nháp trong một bước |
| Vắng | Lịch đang Đã đặt | Vắng |

**Quy tắc:**

- Trùng giờ với lịch khác của **cùng bệnh nhân** chỉ cảnh báo, không chặn. Không kiểm tra trùng lịch của bác sĩ hay phòng.
- Lịch hẹn chưa gắn bác sĩ, chi nhánh.
- Đặt được lịch ở giờ đã qua (để ghi lại lịch quên nhập); không có giới hạn quá khứ.
- Hai người cùng bấm "đến" hay cùng sửa, hủy: chỉ một bên thành công, bên kia nhận lại kết quả hoặc báo đã được xử lý.
- Lịch Đã đặt mà qua ngày không tự chuyển Vắng; nó giữ Đã đặt cho tới khi có người bấm.
- **Lấy số vãng lai** cho bệnh nhân có lịch Đã đặt hôm nay thì hệ thống gắn lịch đó vào số (lịch sớm nhất nếu có nhiều), như bấm
  "đến": lịch thành Đã đến, lý do khám lấy từ lịch ([D62](../../../EcosystemClinic/docs/adr/D62-lay-so-vang-lai-gan-lich-hen-hom-nay.md)).

**Ngoại lệ:**

- Lịch hẹn ngày khác: phải đổi giờ hẹn về hôm nay rồi mới bấm "đến".
- Bệnh nhân đã có số hôm nay (ví dụ hủy số rồi lấy lại): bấm "đến" ở một lịch khác bị từ chối.

## C8. Nhắc tái khám

**Điều kiện trước:** bác sĩ ghi **Ngày hẹn tái khám** trên phiếu khám.

Không có "nhắc toa sắp hết thuốc": hệ thống chưa tính số ngày dùng thuốc của toa.

**Hiện ở đâu:**

- **Chuông thông báo** và **trang chủ**: hai nhóm.
  - **Cần nhắc:** từ ngày hẹn trừ 2 tới hết ngày hẹn ([D64](../../../EcosystemClinic/docs/adr/D64-khung-nhac-tai-kham.md)).
  - **Quá hạn:** ngày hẹn đã qua mà bệnh nhân chưa quay lại; kèm số ngày quá hạn. Chỉ xét ngày hẹn trong 365 ngày gần nhất.
- **Màn Lịch hẹn → Tái khám sắp tới:** ngày hẹn từ hôm nay tới 30 ngày sau (chọn được tới 90). Bấm một dòng để đặt lịch hẹn thật
  (08:00 ngày đó, lý do "Tái khám").

**Quy tắc:**

- Bệnh nhân có phiếu khám (chưa hủy) từ ngày hẹn trở đi là **đã tái khám**: không nhắc nữa, dù lần khám đó là vì lý do khác.
- Phiếu khám đã hủy không tạo nhắc. Bệnh nhân ngưng hoạt động không được nhắc.
- Nhiều phiếu cùng hẹn một ngày: một dòng.
- Ở "Tái khám sắp tới", ngày hẹn đã có lịch hẹn (Đã đặt hoặc Đã đến) đúng ngày đó thì ẩn, vì lịch hẹn thay cho ngày ghi trên phiếu.
- Ở chuông và trang chủ, bệnh nhân đã có lịch hẹn Đã đặt từ hôm nay trở đi thì không nhắc (cả cần nhắc lẫn quá hạn): đã hẹn lại
  ([D64](../../../EcosystemClinic/docs/adr/D64-khung-nhac-tai-kham.md)).
- Hệ thống không gửi tin nhắn cho bệnh nhân; lễ tân tự gọi theo danh sách.

## C9. In và mẫu in

**Phiếu in và quyền:**

| Phiếu | Mở từ | Quyền xem |
|---|---|---|
| Phiếu khám | Phiếu khám → In | `visit.clinical.view` |
| Đơn thuốc | Phiếu khám → In toa | `prescription.view` |
| Phiếu chỉ định cận lâm sàng | Phiếu khám | `paraclinical.view` |
| Kết quả cận lâm sàng | Phiếu khám, màn Cận lâm sàng | `paraclinical.view` |
| Phiếu thu | Sau khi thu tiền | `billing.view` |

**Cấu hình (Cấu hình hệ thống → Tổ chức → Mẫu in, quyền `print.manage`):**

1. **Nhận diện:** tên in, khẩu hiệu, giờ làm việc, địa chỉ, liên hệ, nơi ký, logo (JPG, PNG, WebP ≤ 2 MB).
2. **Mẫu theo loại phiếu:** khổ A4 hoặc A5, cỡ chữ, các trường thông tin bệnh nhân (bật tắt, đổi thứ tự), tối đa 4 người ký, mã QR.
   Có xem trước và khôi phục mặc định.
3. **Kết quả cận lâm sàng theo từng dịch vụ:** bố cục, tiêu đề, số ảnh tối đa, người ký riêng (ở danh mục cận lâm sàng).

**Quy tắc:**

- Phiếu đã phát hành in lại **đúng mẫu lúc phát hành**: phiếu thu theo lúc thu tiền, các phiếu khác theo lần hoàn thành phiếu khám gần
  nhất. Phiếu khám còn nháp in theo mẫu hiện hành. Đổi logo, địa chỉ sau đó không làm phiếu cũ in khác.
- Cấu hình hỏng thì dùng mặc định, không làm hỏng trang in.
- Một nhận diện cho cả phòng khám; chưa in theo chi nhánh.
- Cấu hình in riêng từng dịch vụ cận lâm sàng chưa có phiên bản: phiếu cũ in theo cấu hình hiện hành.

## Trạng thái thay đổi

| Đối tượng | Trạng thái | Chuyển |
|---|---|---|
| Hồ sơ bệnh nhân | Đang dùng ⇄ Đã ngừng | Ngừng cần lý do, không còn phiếu nháp hay lịch đã đặt; dùng lại bất cứ lúc nào |
| Lịch hẹn | Đã đặt → Đã đến, Đã hủy, hoặc Vắng | Chỉ từ Đã đặt; ba trạng thái kia là cuối |
| Nhắc tái khám | Không lưu; tính lúc đọc từ ngày hẹn trên phiếu và các lần khám sau | — |

## Màn hình liên quan

| Màn hình | Đường dẫn |
|---|---|
| Bệnh nhân (danh sách, hồ sơ, lịch sử khám) | `/patients` |
| Lịch hẹn, tái khám sắp tới | `/appointments` |
| Trang chủ (nhắc tái khám), chuông thông báo | `/` |
| Mẫu in | `/settings/print` |
| Trang in | `/visits/:id/print`, `print-prescription`, `print-orders`, `print-result/:orderId`, `receipt` |

## Phát hiện khi đối chiếu (2026-12-28)

### Lỗi đã sửa

| Lỗi | Sửa |
|---|---|
| Hồ sơ đã được xác nhận tạo dù gần trùng (anh chị em sinh đôi, mẹ và con chung số điện thoại) không sửa được nữa: mỗi lần lưu đều kiểm tra trùng, báo xung đột, và màn sửa không có nút xác nhận. | Chỉ kiểm tra trùng khi đổi thông tin nhận diện; màn sửa có nút **Tôi xác nhận đây là người khác, vẫn lưu**. |
| Bệnh nhân quay lại khám **đúng ngày hẹn** vẫn bị báo "quá hạn tái khám" từ hôm sau (điều kiện chỉ tính lần khám **sau** ngày hẹn). | Lần khám từ ngày hẹn trở đi là đã tái khám, ở cả chuông và "Tái khám sắp tới". |
| Chuông và trang chủ vẫn nhắc bệnh nhân ngưng hoạt động, và hiện hai dòng khi hai phiếu cùng hẹn một ngày ("Tái khám sắp tới" thì đã bỏ cả hai). | Bỏ bệnh nhân ngưng hoạt động, gộp một dòng. |

### Đã quyết định

| Mã | Câu hỏi | Quyết định |
|---|---|---|
| Q15 | Bệnh nhân có lịch hẹn hôm nay nhưng được lấy số vãng lai: lịch hẹn treo ở Đã đặt (bấm "đến" sau đó bị từ chối), báo cáo lịch hẹn sai. | Lấy số vãng lai cho bệnh nhân có lịch Đã đặt hôm nay thì tự gắn lịch đó vào số (lịch → Đã đến), giống bấm "đến". Có nhiều lịch hôm nay thì gắn lịch sớm nhất. Làm theo đề xuất ([D62](../../../EcosystemClinic/docs/adr/D62-lay-so-vang-lai-gan-lich-hen-hom-nay.md)). |
| Q16 | Lễ tân (người gọi nhắc, đặt lịch) không có `visit.view`, nên không thấy nhắc tái khám ở chuông, trang chủ, và ô "Tái khám sắp tới" ở màn Lịch hẹn trống mà không báo gì. | Hai API nhắc tái khám nhận `visit.view` **hoặc** `appointment.manage`. Dữ liệu chỉ gồm tên, mã, số điện thoại, ngày; liên kết mở phiếu khám chỉ hiện với người có `visit.view`. Làm theo đề xuất ([D63](../../../EcosystemClinic/docs/adr/D63-le-tan-xem-nhac-tai-kham.md)). |
| Q17 | "Cần nhắc hôm nay" chỉ đúng một ngày (hẹn trừ 2). Hôm đó nghỉ thì lỡ nhắc; ngày hẹn trừ 1 và chính ngày hẹn không hiện ở đâu trong chuông. | "Cần nhắc" từ ngày hẹn trừ 2 **tới hết ngày hẹn**; qua ngày hẹn mới là quá hạn. Ẩn khỏi cả hai nhóm khi bệnh nhân đã có lịch hẹn Đã đặt từ hôm nay trở đi (đã hẹn lại). Làm theo đề xuất ([D64](../../../EcosystemClinic/docs/adr/D64-khung-nhac-tai-kham.md)). |
| Q18 | Không có cách ngừng một hồ sơ trên giao diện; hồ sơ trùng lỡ tạo cứ hiện mãi trong tìm kiếm, gợi ý, so trùng. | Thêm **Ngừng hồ sơ** (quyền `patient.manage`, bắt buộc lý do) và **Dùng lại**. Hồ sơ đã có lượt khám vẫn giữ nguyên lịch sử. Gộp hai hồ sơ (chuyển lượt khám sang hồ sơ kia) để sau. Làm theo đề xuất ([D65](../../../EcosystemClinic/docs/adr/D65-ngung-ho-so-benh-nhan.md)); thêm điều kiện không còn phiếu khám nháp hay lịch hẹn đã đặt. |

### Ghi nhận, chưa cần sửa

- Bấm "Vắng" được cả với lịch hẹn ở tương lai.
- Sửa lịch hẹn sang ngày khác giữ mã cũ (mã mang ngày cũ).
- Số điện thoại không kiểm tra định dạng.
- Đơn thuốc coi thuốc có lô hết hạn đúng hôm nay là "sắp hết hạn" (vẫn phải tích Mua ngoài), còn bán thuốc coi là đã hết hạn. Kết quả
  như nhau: không bán lô đó.

## Tài liệu nguồn

- Code:
  - `src/server/clinical/` (patient-*, appointment-*, queue-*: arrive, markNoShow; print-data);
  - `src/server/reminders/` (nhắc tái khám);
  - `src/server/settings/application/print-*.ts`, `src/shared/print-templates.ts`;
  - `src/app/api/clinical/patients/`, `src/app/api/clinical/appointments/`, `src/app/api/reminders/`, `src/app/api/settings/print/`;
  - `src/app/(clinic)/patients/`, `src/app/(clinic)/appointments/`, `src/app/visits/[id]/print*`, `src/app/visits/[id]/receipt/`.
- Tài liệu: [../clinical.md](../clinical.md), `_bmad-output/planning-artifacts/lich-hen-va-phong-cho.md`,
  `spec-3-1-tim-va-tao-ho-so-benh-nhan.md`.
