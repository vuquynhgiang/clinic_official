---
title: 'Kế hoạch mở rộng quy trình khám (Thu một phần/công nợ, Cận lâm sàng, Cấp thuốc)'
type: 'planning'
created: '2026-11-11'
status: 'giai đoạn A đã triển khai (2026-11-12) theo đề xuất; B và C chưa làm'
related: 'rbac-spec.md, ecosystem-integration-giai-doan-1.md, docs/clinical.md'
---

# Kế hoạch mở rộng quy trình khám

## 1. Hiện trạng (đã làm, đã push)

- Quy trình **Gọn** chạy được: Tiếp đón, Khám, Thu ngân. Phòng chờ dạng kanban theo chặng, đồng hồ chờ, kéo thả thứ tự.
- Thu ngân: thu **đủ một lần**, số tiền do backend tính, hủy khoản thu có lý do, phiếu thu in được, đối soát cuối ngày qua nguồn báo cáo `payments`.
- Kho: **chỉ trừ khi bác sĩ hoàn thành phiếu**. Chưa đổi và các giai đoạn dưới đây **không đổi** quy tắc này (xem mục 4).

## 2. Quyết định đã chốt (2026-11-11)

| Câu hỏi | Trả lời | Hệ quả |
|---|---|---|
| Quy trình thực tế | **Gọn**: Tiếp đón, Khám, Thu ngân; không có quầy thuốc riêng | Chặng Cấp thuốc không có người vận hành riêng |
| Bệnh nhân quyết định mua thuốc ở đâu, lúc nào | **Ngay lúc bác sĩ kê toa** (cờ mua ngoài như hiện tại) | Không cần tách trừ kho khỏi hoàn thành phiếu |
| Việc cần lên kế hoạch | Cận lâm sàng; thu một phần và công nợ; cấp thuốc tại quầy; doanh thu theo tiền đã thu | Xếp thứ tự ở mục 3 |

## 3. Thứ tự đề xuất

| Giai đoạn | Nội dung | Cỡ | Rủi ro | Đề xuất |
|---|---|---|---|---|
| **A** | Thu một phần, công nợ, thực thu | Vừa | Thấp đến vừa | Làm trước |
| **B** | Cận lâm sàng | Lớn | Vừa đến cao | Làm sau A |
| **C** | Cấp thuốc tại quầy | Nhỏ nếu chỉ theo dõi | Cao nếu đụng kho | **Hoãn**, chỉ làm khi mở quầy thuốc riêng |

Lý do: A dựa trên bảng thanh toán đã có và là nhu cầu tài chính hằng ngày. B cần mô hình dữ liệu mới và gói `ALLOW_SUBCLINICAL`. C với quy trình Gọn và quyết định mua thuốc lúc kê toa không có việc nghiệp vụ nào để làm ngoài việc đổi quy tắc kho, nên không nên làm sớm.

## 4. Bất biến cho mọi giai đoạn

- Kho vẫn **chỉ trừ khi hoàn thành phiếu khám**; hoàn kho khi mở lại hoặc hủy như hiện tại. Không có đường trừ kho mới.
- Tiền phải thu và công nợ **tính ra từ phiếu và khoản thu**, không lưu song song một con số "còn nợ".
- Mọi thao tác ghi có thể retry đều có idempotency key. Vị trí bệnh nhân trên phòng chờ vẫn **suy ra** từ dữ liệu, không thêm cột trạng thái riêng.
- Phiếu có khoản thu hiệu lực thì không mở lại hoặc hủy được (giữ như hiện tại).
- Mỗi giai đoạn qua cổng hồi quy: lint, typecheck, test, build, và giữ nguyên các flow của story đã `done`.

## 5. Giai đoạn A: thu một phần, công nợ, thực thu (ĐÃ LÀM 2026-11-12)

Các quyết định đã chốt theo đề xuất: cho ghi nợ toàn bộ kèm lý do; chưa có hạn trả và nhắc nợ; báo cáo hiện cả doanh số và thực thu; hoàn tiền khi hủy thu làm ngoài hệ thống. Bổ sung khi làm: phiếu phải thu 0 đồng cần một lần xác nhận 0 đồng; hủy khoản thu theo từng khoản (`paymentId`); màn Công nợ chỉ hiện menu khi bật chặng Thu ngân.

**Mục tiêu.** Bệnh nhân trả trước một phần hoặc ghi nợ; chủ phòng khám thấy rõ doanh số (phiếu hoàn thành), thực thu (tiền đã nhận) và công nợ.

**Thiết kế đề xuất**
- Cho phép **nhiều khoản thu trên một lượt khám**. Bỏ ràng buộc "một khoản PAID mỗi lượt khám", giữ ràng buộc tổng các khoản PAID **không vượt** tiền phải thu.
- Đã thu = tổng các khoản `PAID`. Còn nợ = tiền phải thu trừ đã thu, chỉ tính khi phiếu đã hoàn thành. Trạng thái Chưa thu, Thu một phần, Đã thu **suy ra**.
- Khi thu thiếu, thu ngân phải xác nhận rõ "ghi nợ phần còn lại". Sau đó thẻ rời cột Chờ thu ngân sang Xong với nhãn "Còn nợ X". Đây là thao tác có chủ đích, không để bệnh nhân vô tình kẹt hay biến mất.
- Màn **Công nợ** cho thu ngân: danh sách bệnh nhân còn nợ, thu thêm từng đợt, mỗi lần thu có số phiếu thu riêng.
- Báo cáo: thêm mẫu **Thực thu theo ngày** và **Công nợ** trên nguồn `payments`; giữ mẫu doanh số theo phiếu. Hai khái niệm tách bạch, không thay thế nhau.
- Hủy khoản thu theo từng khoản, có lý do (quyền `payment.void`). Mở lại hoặc hủy phiếu khám cần hủy hết khoản thu trước.

**Dữ liệu và API (dự kiến)**
- Migration: bỏ index duy nhất từng phần `visit_payments_one_paid_per_visit`; thêm kiểm tra tổng không vượt tiền phải thu trong transaction (khóa dòng lượt khám như hiện nay).
- `POST /visits/:id/payment` nhận thêm `amount` (không còn bắt buộc bằng tiền phải thu) và `settleDebt` khi ghi nợ phần còn lại. Backend vẫn kiểm `0 < amount <= còn phải thu`.
- Phòng chờ và chi tiết phiếu khám trả `due`, `paid`, `outstanding`.

**Quyền.** `payment.collect` cho thu và thu nợ; `payment.void` như cũ. Có thể thêm `payment.debt.view` nếu muốn tách người xem công nợ.

**Kiểm chứng.** Test thu nhiều lần, thu vượt, đồng thời, hủy một khoản, mở lại phiếu khi còn khoản thu, báo cáo thực thu khớp tổng các khoản `PAID`.

**Quyết định cần chủ phòng khám chốt**
1. Có cho **ghi nợ toàn bộ** (không thu đồng nào) không? Đề xuất: có, kèm lý do.
2. Công nợ có **hạn trả** và nhắc nợ không? Đề xuất: giai đoạn đầu chưa, chỉ danh sách và báo cáo.
3. Báo cáo doanh thu mặc định hiển thị **thực thu** hay **doanh số**? Đề xuất: hiện cả hai, mặc định thực thu cho đối soát, doanh số cho phân tích lượt khám.
4. Hoàn tiền khi hủy thu: vẫn làm ngoài hệ thống như hiện tại?

## 6. Giai đoạn B: cận lâm sàng

**Điều kiện.** Gói có cờ `ALLOW_SUBCLINICAL`; chặng `PARACLINICAL` bật trong quy trình (mẫu Đầy đủ hoặc Tùy chỉnh).

**Luồng đề xuất.** Bác sĩ chỉ định, bệnh nhân đi làm (không còn chờ ở phòng bác sĩ), kỹ thuật viên ghi kết quả, bệnh nhân quay lại bác sĩ đọc kết quả, rồi hoàn thành phiếu như cũ.

**Thiết kế đề xuất**
- Danh mục **dịch vụ cận lâm sàng** (mã, tên, giá) do chủ phòng khám khai báo.
- Bảng **chỉ định** gắn với lượt khám: dịch vụ, giá chụp lại tại thời điểm chỉ định, trạng thái Đã chỉ định, Đang thực hiện, Có kết quả, Hủy; kết quả dạng văn bản kèm tệp (dùng lại cơ chế đính kèm ảnh/PDF).
- Tiền phải thu của phiếu = phí khám + toa + các chỉ định chưa hủy (vẫn tính ra, không lưu tổng).
- Phòng chờ thêm hai cột chỉ khi chặng bật: **Đang cận lâm sàng** và **Chờ đọc kết quả**, suy ra từ phiếu nháp và trạng thái các chỉ định. Chưa có hàng đợi riêng cho từng phòng cận lâm sàng ở giai đoạn đầu.
- Quyền mới: `paraclinical.order` (bác sĩ, đi kèm ghi phiếu), `paraclinical.perform` (kỹ thuật viên ghi kết quả), `paraclinical.catalog` (quản lý danh mục). Nguồn báo cáo `paraclinical_orders`.

**Rủi ro chính.** Trạng thái suy ra phức tạp hơn nhiều (phiếu nháp, nhiều chỉ định, hủy một phần); tương tác với thu ngân (thu trước hay sau); mobile chưa có màn kết quả. Cần spec riêng và review trước khi code.

**Quyết định cần chủ phòng khám chốt (trước khi viết spec B)**
1. Thu tiền **trước hay sau** khi làm cận lâm sàng?
2. Ai nhập kết quả: kỹ thuật viên hay bác sĩ? Kết quả là văn bản, tệp, hay cả hai?
3. Có **gửi xét nghiệm ngoài** (không thực hiện tại phòng khám) không?
4. Bác sĩ có được **hoàn thành phiếu khi chưa có kết quả** không?
5. Giá cận lâm sàng cố định theo danh mục hay được sửa theo ca?

## 7. Giai đoạn C: cấp thuốc tại quầy (hoãn)

Với quy trình Gọn và quyết định mua thuốc lúc kê toa, không cần chặng này. Nếu phòng khám mở quầy thuốc riêng sau này có hai mức:
- **Theo dõi** (không đụng kho): thêm bước "Đã giao thuốc" trên phòng chờ. Rủi ro thấp.
- **Quyết định mua ngoài tại quầy:** tách trừ kho khỏi hoàn thành phiếu, đổi cách hoàn kho, báo cáo doanh thu. Rủi ro cao; chỉ làm khi có nhu cầu thật và phải có spec riêng.

## 8. Việc song song: R7 (phân quyền)

Bật `RBAC_MODE=shadow` trên môi trường thật, theo dõi log `rbac_would_deny` 1 đến 2 tuần, chỉnh vai trò, rồi `enforce`. Không phụ thuộc các giai đoạn trên nhưng nên xong trước khi cho nhân viên dùng thật, đặc biệt trước khi thêm quyền cho thu nợ và cận lâm sàng.
