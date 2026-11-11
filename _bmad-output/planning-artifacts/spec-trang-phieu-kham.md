---
title: 'Spec - Trang Phiếu khám là trung tâm, phân quyền xem theo nhóm dữ liệu'
type: 'spec'
created: '2026-11-11'
status: 'đã duyệt theo đề xuất (2026-11-11); V1 và V2 đã làm (bố cục làm lại theo yêu cầu 2026-11-11), V3 và V4 chưa'
related: 'spec-quy-trinh-can-lam-sang.md, rbac-spec.md, docs/clinical.md'
---

# Spec: trang Phiếu khám đầy đủ

## 1. Mục tiêu

Mọi người cùng làm việc trên **một phiếu khám**, mở bằng **một trang riêng** (không còn popup tạo, sửa, xem chi tiết):
- Bác sĩ thấy thông tin chung, khám lâm sàng, chẩn đoán, kết luận, chỉ định cận lâm sàng và kết quả, kê toa thuốc, chi phí.
- Người thực hiện cận lâm sàng thấy đúng **mục bác sĩ chỉ định** (kèm ghi chú lâm sàng của bác sĩ) và ghi kết quả ngay trên phiếu, không thấy phần không cần.
- Sau khi có kết quả, bác sĩ kê toa ngay trên cùng phiếu rồi hoàn thành.
- Mỗi **nhóm dữ liệu** có quyền xem riêng, và server chỉ trả đúng nhóm người dùng được xem.

## 2. Hiện trạng

- Phiếu khám nằm trong một màn hình ~1000 dòng với 4 popup: tạo/sửa, chi tiết, hoàn thành, mở lại. Thẻ Cận lâm sàng, toa, đính kèm lồng trong các popup đó.
- Quyền xem hiện là **tất cả hoặc không**: `visit.view` cho xem mọi thứ (chẩn đoán, toa, tiền). Chưa có cách cho kỹ thuật viên xem chỉ định mà không thấy chẩn đoán hay toa.
- Các màn hình khác dẫn tới `/visits?visitId=…` để mở popup chi tiết.

## 3. Trang `/visits/[id]`

**Bố cục.** Hai cột. Cột chính là các nhóm dữ liệu xếp dọc, có thanh neo để nhảy tới từng nhóm; cột phải cố định (sticky) gồm trạng thái, tiến độ, chi phí và nút hành động.

| Nhóm | Nội dung | Ghi chú |
|---|---|---|
| **Tiêu đề** | Bệnh nhân (tên, mã, tuổi, giới), mã phiếu, ngày khám, trạng thái, nút hành động | Luôn hiện (cần `visit.view`) |
| **1. Thông tin chung** | Hành chính bệnh nhân, lý do khám, vị trí cơ thể, lịch sử vị trí | Nhóm *Chung* |
| **2. Khám & kết luận** | Mô tả bệnh, khám thực thể, chẩn đoán, kết luận, lời dặn, hẹn tái khám, ảnh/tệp chung | Nhóm *Lâm sàng* |
| **3. Cận lâm sàng** | Chỉ định (dịch vụ, ghi chú lâm sàng của bác sĩ, trạng thái), kết quả và tệp | Nhóm *Cận lâm sàng* |
| **4. Toa thuốc** | Dòng thuốc, mua ngoài, tổng toa, xem trước FEFO | Nhóm *Toa thuốc* |
| **5. Chi phí & thanh toán** | Phí khám, toa, cận lâm sàng, tổng, đã thu, còn nợ, các khoản thu | Nhóm *Chi phí* |
| **6. Lịch sử thao tác** (giai đoạn sau) | Ai làm gì, lúc nào (từ audit) | Nhóm *Chi phí* hoặc quản lý |

**Cột phải.** Trạng thái phiếu, thanh tiến độ suy ra từ dữ liệu (Khám → Cận lâm sàng → Kê toa → Hoàn thành → Thu ngân), tóm tắt chi phí, và nút hành động theo trạng thái và quyền: Lưu, Hoàn thành (trừ kho), Mở lại, Hủy phiếu, In (toa, phiếu chỉ định, phiếu thu).

**Lưu từng nhóm.** Mỗi nhóm lưu riêng và có dấu "chưa lưu"; rời trang khi còn chưa lưu thì hỏi lại. Nhờ vậy kết quả cận lâm sàng do kỹ thuật viên ghi **không ghi đè** chẩn đoán bác sĩ đang gõ dở.

**Cập nhật gần thời gian thực.** Trang tự làm mới nhóm Cận lâm sàng mỗi 10 đến 15 giây; có kết quả mới thì hiện dải "Có kết quả mới: Xét nghiệm máu" kèm nút nhảy tới. Nhóm đang sửa dở không bị thay.

**Thêm phiếu khám.** Nút này chuyển tới `/visits/new`: chọn bệnh nhân, ngày và lý do, tạo phiếu nháp rồi vào thẳng `/visits/[id]`. Mở từ phòng chờ, lịch hẹn, hồ sơ bệnh nhân đều tới `/visits/[id]`. Đường dẫn cũ `/visits?visitId=…` tự chuyển sang trang mới.

**Màn kỹ thuật viên** `/paraclinical` giữ vai trò danh sách việc; bấm một dòng mở `/visits/[id]#can-lam-sang` với đúng các nhóm kỹ thuật viên được xem.

## 4. Nhóm dữ liệu và quyền xem (đề xuất, cần duyệt)

**Quyền mới:** `visit.clinical.view` (Khám & kết luận), `paraclinical.view` (xem chỉ định và kết quả), `prescription.view` (xem toa), `billing.view` (xem chi phí và thanh toán). `visit.view` còn nghĩa là mở được phiếu và xem nhóm Chung. Quyền **ghi** giữ nguyên (`visit.write`, `paraclinical.order`, `paraclinical.perform`, `payment.collect`, `payment.void`); ai ghi được một nhóm thì mặc nhiên xem được nhóm đó.

| Vai trò | Chung | Khám & kết luận | Cận lâm sàng | Toa thuốc | Chi phí |
|---|---|---|---|---|---|
| Quản lý | xem | xem | xem | xem | xem |
| Bác sĩ | xem | xem, sửa | xem, chỉ định | xem, sửa | xem |
| Kỹ thuật viên | xem (tối giản) | **không** | xem, ghi kết quả | **không** | **không** |
| Dược sĩ | xem | không | không | xem (hoàn thành phiếu, trừ kho) | không |
| Thu ngân | xem (tối giản) | **không** | xem dịch vụ và giá | xem dòng tính tiền | xem, thu |
| Lễ tân | không mở phiếu (làm việc qua lịch hẹn, phòng chờ) | không | không | không | không |
| Thủ kho | không | không | không | không | không |

*Tối giản* = tên, mã hồ sơ, tuổi, giới, mã phiếu, ngày khám, không gồm lý do khám và vị trí. Thu ngân xem dòng thuốc chỉ để tính tiền (tên, số lượng, thành tiền), không thấy chẩn đoán.

**Ghi chú lâm sàng của chỉ định.** Kỹ thuật viên không được xem chẩn đoán, nhưng cần biết vì sao chỉ định. Mỗi chỉ định có thêm ô **Ghi chú / lý do chỉ định** (bác sĩ nhập, cột mới `paraclinical_orders.clinical_note`), và đó là phần lâm sàng duy nhất kỹ thuật viên thấy.

Chủ phòng khám chỉnh quyền các vai trò trong tab Vai trò như hiện nay (các quyền mới nằm trong nhóm "Khám bệnh").

## 5. Phía server: chỉ trả đúng nhóm được xem

Giống cách che giá nhập (`purchasePrice`) khi thiếu `stock.cost.view`: một bộ lọc dùng chung theo nhóm, áp ở **server**, giao diện chỉ phản ánh. Phần bị che trả về rỗng kèm danh sách `hiddenGroups` để giao diện hiện "Bạn chưa có quyền xem nhóm này" thay vì để trống.

Mọi nơi trả dữ liệu phiếu khám phải qua cùng bộ lọc (rủi ro lớn nhất của spec này, V1 liệt kê và vá từng nơi):
- `GET /api/clinical/visits` (danh sách) và `GET /api/clinical/visits/:id`.
- Toa: `GET .../prescription`, `.../prescription/preview`, `.../stock-deductions`.
- Đính kèm chung (thuộc nhóm Lâm sàng), chỉ định cận lâm sàng, khoản thu.
- Hồ sơ bệnh nhân (lịch sử phiếu), nhắc tái khám, các bản in.
- Nguồn báo cáo (`visits`, `paraclinical_orders`, `payments`) đã có quyền dataset riêng, **kiểm lại** khớp nhóm mới; Trợ lý AI dùng chung quyền báo cáo.
- App mobile đọc cùng API nên nhận dữ liệu đã lọc; mobile cần chịu được nhóm bị ẩn.

## 6. Chia lát

| Lát | Nội dung | Rủi ro |
|---|---|---|
| **V1** | Quyền mới và ma trận vai trò; bộ lọc theo nhóm ở server và test từng vai trò; trang `/visits/[id]` **chỉ xem** đủ các nhóm; mọi liên kết mở phiếu chuyển sang trang mới | Vừa (phủ hết các nơi trả dữ liệu) |
| **V2** | Sửa ngay trên trang: lưu từng nhóm, toa thuốc, vị trí cơ thể, đính kèm; `/visits/new`; bỏ popup tạo và sửa | Cao (viết lại phần lớn màn hình cũ) |
| **V3** | Hành động trong trang: hoàn thành, mở lại, hủy; thanh tiến độ; làm mới tự động và dải "có kết quả mới"; ghi chú lâm sàng của chỉ định; kỹ thuật viên ghi kết quả ngay trong trang | Vừa |
| **V4** | Lịch sử thao tác, dọn code popup cũ, đối chiếu mobile | Thấp |

Mỗi lát đưa lên được độc lập, qua cổng hồi quy (lint, typecheck, test, build) và giữ nguyên các luồng đã `done` (thu ngân, công nợ, cận lâm sàng, hoàn thành trừ kho). Kho không đổi: vẫn chỉ trừ khi hoàn thành phiếu.

## 7. Bất biến

- Quy tắc nghiệp vụ không đổi: hoàn thành trừ kho FEFO, mở lại hoàn kho, phiếu đã hoàn thành khóa sửa, chỉ định chặn hoàn thành, thu ngân và công nợ.
- Không lưu dữ liệu tính lại được song song (tổng tiền, tiến độ); thanh tiến độ và tổng đều tính ra.
- Quyền xem do **server** quyết định; ẩn trên giao diện chỉ là tiện lợi.
- Mọi thao tác ghi có thể retry vẫn idempotent.

## 8. Cần chủ phòng khám chốt

1. **Ma trận ở mục 4** có đúng không? Điểm nhạy: Kỹ thuật viên không thấy lý do khám và chẩn đoán (chỉ thấy ghi chú chỉ định); Thu ngân thấy dòng thuốc nhưng không thấy chẩn đoán; Lễ tân không mở phiếu.
2. **Ghi chú lâm sàng của chỉ định** (`clinical_note`) có cần bắt buộc nhập không, hay tùy chọn? Đề xuất: tùy chọn.
3. **Bố cục:** một trang cuộn dài có thanh neo và cột phải cố định (đề xuất), hay chia tab theo nhóm?
4. Trang có cần **in cả phiếu khám** (bản tóm tắt) ngay trong V1 không, hay giữ các bản in hiện có?

## 9. Ghi chú triển khai V1

- Lọc theo nhóm dùng một chỗ chung (`src/server/authz/visit-access.ts`: `visitAccessFor`, `redactVisit`); trang `/visits/[id]` lấy dữ liệu qua `buildVisitPage` (đã lọc), có test từng vai trò.
- Lệch nhẹ so với bảng mục 4: thu ngân xem dòng tính tiền (tên thuốc, số lượng, thành tiền) thông qua nhóm **Chi phí** chứ không cần quyền xem toa; số điện thoại bệnh nhân hiện theo quyền `patient.view`; lý do khám và vị trí cơ thể thuộc nhóm Khám và kết luận (Kỹ thuật viên không thấy).
- Chưa có: ghi chú lý do chỉ định (`clinical_note`), sửa ngay trên trang, `/visits/new` (V2, V3).
- **Làm lại bố cục (2026-11-11):** tiến độ thành stepper ngang giữa trên cùng, chi phí thành hàng thẻ phía trên, "Đi tới" thành tab ngang trong cùng một trang, trường chỉ có gạch dưới. V2 đã làm: sửa ngay trên trang, `/visits/new`, bỏ hai popup tạo và sửa ở danh sách; popup chi tiết đã bỏ từ V1. Chưa làm (V3): hoàn thành, mở lại, hủy ngay trong trang; ghi chú lý do chỉ định.
- **V3 đã làm:** hoàn thành, mở lại, hủy phiếu ngay trong trang (dùng chung hộp thoại với danh sách). Còn lại: ghi chú lý do chỉ định (V4).
- **V4 đã làm một phần:** ghi chú lý do chỉ định (`clinical_note`). Chưa làm: lịch sử thao tác trong trang, đối chiếu app mobile, làm mới tự động và dải "có kết quả mới".
