---
title: Clinical Template Baseline — TH Clinic
status: needs-owner-signoff
updated: 2026-09-19
owner: Product/BA
approver: Chủ phòng khám
---

# Clinical Template Baseline

## Bệnh nhân

### Đối chiếu schema AppSheet đã quan sát

AppSheet hiện có các trường `ID`, `Patient's Name`, `DayofBirth`, `Gender`, `Phone`, `Address`, `Medical History` và quan hệ ảo `Hồ sơ bệnh án` tới `Transactions`. Trong cấu hình đang quan sát, một số trường hành chính (`DayofBirth`, `Gender`, `Phone`, `Address`, `Medical History`) được đánh dấu bắt buộc. Đây là yêu cầu parity cần xác nhận với chủ phòng khám; không tự động biến thành quyết định UX Web trước khi walkthrough nghiệp vụ.

| Trường | Bắt buộc | Ghi chú |
|---|---|---|
| Mã hồ sơ | Có, tự sinh | Giữ source ID khi migration |
| Họ tên | Có | Hỗ trợ tiếng Việt |
| Giới tính | Có | Danh mục được duyệt |
| Ngày sinh hoặc năm sinh | Có ít nhất một | Không tự suy diễn ngày khi chỉ biết năm |
| Số điện thoại | Không | Lưu raw + canonical để tìm kiếm |
| Địa chỉ | Không | Dữ liệu nhạy cảm |
| Ghi chú hành chính | Không | Có audit khi sửa |

## Lượt khám chung

### Đối chiếu schema Transactions đã quan sát

Các trường đã xác nhận gồm bệnh nhân, lần khám, ngày khám, chẩn đoán, mô tả bệnh, hình ảnh và kết luận; các trường dereference gồm năm sinh, tên, giới tính, điện thoại; ngoài ra có `Revisit`, `Month`, `Year`, quan hệ dòng thuốc và `MedicalPrice`. Cần kiểm tra tiếp toàn bộ 29 cột và mẫu siêu âm thực tế trước khi chốt template.

| Trường | Bắt buộc trước chốt |
|---|---|
| Ngày/giờ khám | Có |
| Lý do khám | Có |
| Triệu chứng | Có |
| Dấu hiệu khám | Có |
| Chẩn đoán | Có |
| Kết luận | Có |
| Khuyến nghị | Không |
| Phí dịch vụ | Có |

## Mẫu siêu âm cần kiểm kê từ AppSheet

| Template ID | Tên hiện dùng | Trường/số đo bắt buộc | Ảnh/bố cục | Golden PDF | Trạng thái |
|---|---|---|---|---|---|
| US-001 | Print PDF Task - 1_BodyTemplate_20260228_172630 | `Revisit`, `Name`, `Gender`, `Address`, `DayofBirth`, `Diagnosis`, `Phone`, `Description`, `Picture`, `Conclusion`, `Date`, `Signature` | A4; phần mô tả và hình ảnh nằm hai cột; thông tin bệnh nhân và kết luận phía dưới | Đã có template Google Docs; cần tạo golden PDF từ dữ liệu UAT | MAPPED — chờ owner sign-off |

### Quyết định triển khai phiếu in

- Khi tạo phiếu khám mới, Web hiển thị nút `Tạo phiếu in`/`In phiếu khám`.
- Dữ liệu phiếu khám được fill vào template theo phiên bản lượt khám hiện tại; không tạo Bot tự động.
- Nếu người dùng sửa phiếu khám sau khi đã tạo bản in, bản in mới phải được tạo từ phiên bản mới; bản cũ không bị ghi đè nếu đã lưu thành artifact.

Mỗi mẫu tối thiểu có: loại siêu âm, chỉ định, mô tả/phát hiện, số đo theo mẫu, kết luận, khuyến nghị và ảnh đính kèm. Bảng chỉ được ký duyệt khi mọi mẫu đang dùng trên AppSheet đã có một dòng, một file PDF chuẩn và dữ liệu UAT tương ứng.
