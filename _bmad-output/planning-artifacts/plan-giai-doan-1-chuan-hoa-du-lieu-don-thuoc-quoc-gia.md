---
title: 'Giai đoạn 1: chuẩn hóa dữ liệu và danh mục cho đơn thuốc quốc gia'
status: 'S1, S2, S3 (trừ đơn vị tính, đường dùng dạng bảng) S4 (nhập tay SĐK, nhập CSV) và S5 (liều có cấu trúc, mã đơn 14 ký tự) và S6 (bộ dựng payload, kiểm tra sẵn sàng gửi, báo cáo thiếu dữ liệu) đã làm; giai đoạn 1 hoàn tất về mặt code, còn các quyết định mở ở mục 8'
source: 'tai_lieu_tich_hop_don_thuoc_quoc_gia.md (API api.donthuocquocgia.vn: đăng nhập cơ sở, thêm/xóa bác sĩ, đăng nhập bác sĩ, gửi đơn thuốc)'
---

## 1. Phạm vi và nguyên tắc

**Mục tiêu giai đoạn 1:** dữ liệu và danh mục trong hệ thống đủ và đúng chuẩn để **dựng được payload `gui-don-thuoc` hợp lệ** (trừ chữ ký số) từ một phiếu khám. Chưa gọi API, chưa ký số (giai đoạn 2 và 3).

Nguyên tắc:
- **Bật bằng cờ** (`NATIONAL_RX`, theo cơ sở). Cờ tắt thì mọi thứ chạy như hiện nay; không ép trường mới.
- **Ràng buộc chỉ áp khi gửi đơn** (cờ bật, phiếu có thuốc kê đơn). Bác sĩ vẫn khám và lưu nháp bình thường, hệ thống báo cụ thể đơn còn thiếu gì.
- **Một nguồn sự thật:** không lưu song song dữ liệu tính lại được (vd cach_dung dựng từ liều, lần, ngày chứ không nhập hai nơi).
- **Dữ liệu cũ nâng dần:** có báo cáo thiếu dữ liệu và công cụ gán hàng loạt, không chặn vận hành.
- Mọi thay đổi theo migration có đường lùi, có test tích hợp, không phá cổng hồi quy hiện tại.

## 2. Đối chiếu 27 trường đặc tả với hệ thống

| # | Trường API | Nguồn trong hệ thống | Hiện trạng | Việc cần làm |
|---|---|---|---|---|
| 1 | `loai_don_thuoc` (c, h, n, y) | không có | thiếu | Phân loại ở **thuốc** (nhóm kê đơn); một phiếu có thể sinh **nhiều đơn** theo loại |
| 2 | `ma_don_thuoc` (14 ký tự `xxxxxyyyyyyy-z`) | không có | thiếu | Sinh khi chốt đơn: 5 ký tự mã BHXH của cơ sở + 7 ký tự `0-9a-z` ngẫu nhiên không trùng + `-` + loại; ràng buộc duy nhất |
| 3 | `ho_ten_benh_nhan` | `Patient.fullName` | có | tối đa 500 ký tự (đã đủ) |
| 4 | `ngay_sinh_benh_nhan` (d/m/Y, **bắt buộc**) | `birthDate`, `birthYear` | thiếu khi chỉ có năm sinh | Bắt buộc ngày sinh đầy đủ khi kê đơn; rà bệnh nhân cũ |
| 5 | `ma_dinh_danh_y_te` (10 ký tự) | không có | thiếu | Thêm trường, kiểm tra 10 ký tự; nguồn cấp cần xác nhận (mục 8) |
| 6 | `ma_dinh_danh_cong_dan` (12 số) | không có | thiếu | Thêm CCCD, kiểm tra 12 chữ số |
| 7 | `can_nang` (kg) | không có | thiếu | Lưu **theo lần khám** (đổi theo thời điểm), bắt buộc với trẻ nhỏ theo thực hành lâm sàng |
| 8 | `gioi_tinh` (1 chưa có, 2 Nam, 3 Nữ) | `Patient.gender` (MALE, FEMALE, OTHER, UNKNOWN) | khác bộ giá trị | Bảng ánh xạ; OTHER và UNKNOWN đều về 1 |
| 9 | `ma_so_the_bao_hiem_y_te` | không có | thiếu | Thêm trường; **đặc tả ghi 10 ký tự nhưng ví dụ 15 ký tự**, cần xác nhận |
| 10 | `thong_tin_nguoi_giam_ho` (**bắt buộc dưới 72 tháng tuổi**) | không có | thiếu | Thêm họ tên, SĐT, địa chỉ người giám hộ; kiểm tra tự động theo ngày sinh |
| 11 | `dia_chi` | `Patient.address` + `ward` + `province` | có | Ghép chuỗi tối đa 500 ký tự; danh mục địa danh đã chuẩn (mục 3.9) |
| 12 | `chan_doan[]` (mã ICD-10, tên, kết luận; **bắt buộc**) | `Visit.diagnosis` (văn bản), `conclusion` | thiếu mã | Danh mục ICD-10; phiếu khám có nhiều dòng chẩn đoán |
| 13 | `luu_y` (2000) | `Visit.recommendation` | gần đúng | Thống nhất nghĩa với `loi_dan` (mục 8) |
| 14 | `hinh_thuc_dieu_tri` (bắt buộc với loại c) | không có | thiếu | Danh mục hình thức điều trị của Bộ Y tế (giá trị chưa có trong tài liệu) |
| 15 | `dot_dung_thuoc[]` (bắt buộc với loại h, n, y) | không có | thiếu | Đợt dùng thuốc: số thứ tự, từ ngày, đến ngày, số thang (YHCT) |
| 16-22 | `thong_tin_don_thuoc[]`: `ma_thuoc` (20), `biet_duoc`, `ten_thuoc`, `don_vi_tinh`, `so_luong`, `cach_dung` (500) | `PrescriptionLine` + `Medicine` | thiếu nhiều | Xem mục 3.1 đến 3.3 và mục 4 |
| 23 | `loi_dan` (2000) | `Visit.recommendation` | có | ánh xạ |
| 24 | `so_dien_thoai_nguoi_kham_benh` (12 số) | `Patient.phoneRaw` | có | chuẩn hóa chỉ giữ chữ số |
| 25 | `ngay_tai_kham` (**số ngày**) | `Visit.revisitDate` (ngày) | khác dạng | Tính số ngày từ ngày kê đơn đến ngày hẹn |
| 26 | `ngay_gio_ke_don` (Y-m-d H:i:s) | thời điểm hoàn thành phiếu | có thể suy ra | Chốt thời điểm kê đơn (mục 8) |
| 27 | `signature` (bắt buộc) | không có | **giai đoạn 3** | Chưa làm; chưa rõ **ký nội dung nào, định dạng nào** (mục 8) |

Điểm cần lưu ý từ chính tài liệu: không có API **sửa** hoặc **hủy** đơn đã gửi; chỉ có `gui-don-thuoc`. Cách xử lý khi mở lại hay hủy phiếu đã gửi phải hỏi Cục Quản lý Khám chữa bệnh.

## 3. Danh mục cần chuẩn hóa

### 3.1 Danh mục thuốc (quan trọng nhất)
Hiện `Medicine` chỉ có tên, loại (uống, tiêm, dụng cụ), đơn vị cơ sở (**chỉ Hộp hoặc Cái**), quy đổi, giá. Tên đang gộp biệt dược, hoạt chất và hàm lượng (vd "Deslornine Desloratadin 5mg Abbott"), nên không tách được `biet_duoc` và `ten_thuoc`.

Thêm cho mỗi thuốc:
- **Tên thương mại** và **hoạt chất, hàm lượng** (dùng cho `ten_thuoc` và `biet_duoc`).
- **Mã thuốc quốc gia** `ma_thuoc` (tối đa 20 ký tự, dạng số đăng ký như `VD-12345-19`).
- **Nhóm kê đơn:** thường (c), hướng thần và tiền chất (h), gây nghiện (n), y học cổ truyền (y).
- **Đơn vị kê đơn** (viên, gói, chai, lọ...) và quy đổi sang đơn vị tồn kho, **đường dùng**, dạng bào chế.
- **Loại trừ khỏi đơn quốc gia:** dụng cụ y tế không được gửi như thuốc.
- Nạp **danh mục dược quốc gia** làm bảng tra cứu (nguồn cần chốt) để chọn thuốc theo số đăng ký, kèm công cụ nhập CSV. Với 33 thuốc hiện có: gợi ý tự động từ tên, **người có chuyên môn duyệt** từng thuốc, không tự gán.

### 3.2 Đơn vị tính và đường dùng
Thay enum Hộp, Cái bằng **bảng đơn vị** (Viên, Gói, Chai, Lọ, Ống, Tuýp, Vỉ, Hộp, Thang...) với quy đổi; thêm bảng **đường dùng** (uống, tiêm, bôi, nhỏ mắt, đặt...).

### 3.3 Liều dùng có cấu trúc
Dòng toa thêm: liều mỗi lần, đơn vị liều, số lần mỗi ngày, số ngày dùng, thời điểm dùng, ghi chú. Hệ thống **tự dựng `cach_dung`** (tối đa 500 ký tự) và **tự tính `so_luong`**. Thông tư 26/2025 yêu cầu ghi liều mỗi lần, số lần, số ngày.

### 3.4 ICD-10
Nạp danh mục ICD-10 của Bộ Y tế (mã, tên tiếng Việt, chương). Phiếu khám có nhiều dòng chẩn đoán (mã, tên, kết luận); cột chẩn đoán văn bản cũ giữ nguyên để hiển thị, bác sĩ gán mã dần.

### 3.5 Hình thức điều trị và loại đơn
Bảng hình thức điều trị (giá trị lấy từ danh mục Bộ Y tế, **chưa có trong tài liệu**) và bảng loại đơn c, h, n, y.

### 3.6 Bệnh nhân
CCCD 12 số, mã định danh y tế 10 ký tự, số thẻ BHYT, người giám hộ (họ tên, SĐT, địa chỉ), ngày sinh đầy đủ. Kiểm tra định dạng và quy tắc dưới 72 tháng tuổi. Cân nặng nằm ở phiếu khám.

### 3.7 Bác sĩ
Hồ sơ hành nghề: số chứng chỉ hành nghề, **mã liên thông bác sĩ**, chuyên khoa. Mật khẩu hệ thống quốc gia của bác sĩ **lưu mã hóa riêng**, quyền xem và sửa hẹp (cần cân nhắc ở giai đoạn 2).

### 3.8 Cơ sở
Mục cấu hình mới trong Tổ chức: **mã bảo hiểm cơ sở KCB (5 ký tự)**, mã liên thông cơ sở, địa chỉ, SĐT (dùng lại nhận diện mẫu in). Thông tin đăng nhập quốc gia lưu mã hóa, thuộc giai đoạn 2.

### 3.9 Địa danh
Đã có **34 tỉnh và 3.321 xã** theo đơn vị hành chính sau sáp nhập. Chỉ cần đối chiếu định kỳ với danh mục hiện hành, không làm lại.

### 3.10 Dịch vụ cận lâm sàng (tùy chọn)
Tài liệu **không yêu cầu**; có thể gắn mã dịch vụ kỹ thuật của Bộ Y tế ở pha sau để chuẩn bị cho các liên thông khác. Không nằm trong giai đoạn 1.

## 4. Mô hình đơn thuốc

- Phiếu khám vẫn có **một toa** như hiện nay; thêm khái niệm **đơn thuốc quốc gia** sinh khi chốt, **tách theo loại** (thuốc gây nghiện và hướng thần phải đơn riêng), mỗi đơn có mã 14 ký tự riêng.
- Số lượng trong đơn quốc gia tính theo **đơn vị kê đơn** (viên...), còn tồn kho trừ theo đơn vị cơ sở; cần quy đổi nhất quán, không làm thay đổi cách trừ kho FEFO hiện có.
- Mã đơn sinh một lần, bất biến, duy nhất; mở lại rồi hoàn thành lại thì **giữ mã** hay cấp mã mới là quyết định cần chốt (mục 8).

## 5. Bộ kiểm tra hợp lệ

Một module duy nhất kiểm tra "đơn đủ điều kiện gửi" và trả **danh sách lỗi tiếng Việt theo từng trường** (thiếu CCCD, trẻ dưới 72 tháng chưa có người giám hộ, thuốc chưa có mã quốc gia, chẩn đoán chưa có mã ICD...). Hiển thị ngay trên trang phiếu khám và chặn hay cảnh báo tùy cấu hình. Đây cũng là chỗ dựng payload và là nơi test snapshot.

## 6. Dữ liệu cũ và nhập liệu

- Báo cáo **thiếu dữ liệu** (bệnh nhân chưa có ngày sinh đầy đủ, thuốc chưa có mã quốc gia, bác sĩ chưa có mã liên thông...).
- Công cụ **gán hàng loạt** và nhập CSV cho danh mục thuốc; màn duyệt từng thuốc.
- Hiện dữ liệu rất nhỏ (33 thuốc, 3 bệnh nhân) nên việc chuyển rất nhẹ ở môi trường này; phòng khám khác có thể lớn hơn.

## 7. Lát cắt triển khai

| Lát | Nội dung | Ước lượng |
|---|---|---|
| **S1** | Cờ `NATIONAL_RX`, cấu hình cơ sở (mã BHXH, mã liên thông), hồ sơ bác sĩ | 3 đến 4 ngày |
| **S2** | Bệnh nhân (CCCD, định danh y tế, BHYT, ngày sinh, người giám hộ), cân nặng theo phiếu | 4 đến 5 ngày |
| **S3** | Danh mục chuẩn: đơn vị, đường dùng, ICD-10, hình thức điều trị; chẩn đoán nhiều dòng | 5 đến 7 ngày |
| **S4** | Mở rộng danh mục thuốc, nạp danh mục dược quốc gia, màn duyệt 33 thuốc, nhập CSV | 5 đến 7 ngày |
| **S5** | Kê đơn có cấu trúc (liều, lần, ngày), tách đơn theo loại, sinh mã đơn 14 ký tự | 6 đến 8 ngày |
| **S6** | Bộ kiểm tra hợp lệ, màn "sẵn sàng gửi", báo cáo thiếu dữ liệu, dựng payload và xem trước | 4 đến 5 ngày |

Tổng khoảng **4 đến 6 tuần** làm tuần tự, chưa tính chờ nguồn dữ liệu danh mục và chờ phản hồi từ Cục. Mỗi lát tự đưa lên được, qua lint, typecheck, test, build và giữ nguyên các luồng đã hoàn thành.

**Tiêu chí hoàn thành giai đoạn 1:** từ một phiếu mẫu loại **c** và một phiếu loại **h**, hệ thống dựng đúng JSON `gui-don-thuoc` theo đặc tả (trừ `signature`), mọi lỗi dữ liệu hiện thành danh sách tiếng Việt cụ thể, test snapshot đạt, cờ tắt thì hành vi cũ không đổi.

## 8. Quyết định và câu hỏi cần chốt

**Cần hỏi Cục Quản lý Khám chữa bệnh hoặc nhà cung cấp:**
1. `signature`: ký **nội dung nào** (toàn bộ JSON, chuỗi chuẩn hóa hay một phần), định dạng (chuỗi Base64 bắt đầu `MIIK` gợi ý CMS hoặc PKCS#7), thuật toán và quy cách chứng thư.
2. Danh mục **hình thức điều trị** (giá trị 1, 2, 3... nghĩa gì) và nguồn tải danh mục **thuốc** để lấy `ma_thuoc`; thuốc chưa có số đăng ký thì xử lý ra sao.
3. Mã thẻ BHYT: **10 hay 15 ký tự** (đặc tả và ví dụ không khớp). Mã định danh y tế 10 ký tự do ai cấp.
4. Không có API sửa hay hủy đơn: phiếu đã gửi mà **mở lại hoặc hủy** thì làm thế nào.
5. Quy tắc tách đơn: thuốc gây nghiện và hướng thần có bắt buộc đơn riêng không (mình đang giả định có).

**Cần bạn quyết định:**
6. Đơn vị **số lượng trong đơn** là viên hay hộp, và có cho bác sĩ chọn đơn vị kê hay không.
7. Thuốc chưa đủ mã quốc gia thì **chặn hoàn thành phiếu** hay chỉ **cảnh báo** và để đơn ở trạng thái "chưa đủ điều kiện gửi".
8. `luu_y` và `loi_dan` ánh xạ từ `Visit.recommendation` thế nào (hiện chỉ có một ô "lời dặn").
9. `ngay_gio_ke_don` lấy lúc **bấm hoàn thành** hay lúc **chốt toa**.
10. Mở lại rồi hoàn thành lại phiếu: **giữ mã đơn** hay cấp mã mới.
11. Bác sĩ có dùng **tài khoản hệ thống riêng** cho mỗi người không (đơn quốc gia gắn với từng bác sĩ nên phòng khám dùng chung tài khoản sẽ không đủ).

## 9. Rủi ro

- Danh mục thuốc quốc gia chưa có nguồn nạp, làm S4 trễ.
- Nghĩa của `signature` chưa rõ có thể buộc đổi mô hình ở giai đoạn 3 (nên lưu bản payload chuẩn hóa bất biến từ giai đoạn 1).
- Bác sĩ chưa có mã liên thông hoặc chứng chỉ hành nghề, đơn không gửi được dù dữ liệu đủ.
- Phòng khám dùng chung tài khoản làm mất khả năng gán đơn cho đúng bác sĩ.

## 10. Đã chốt trong quá trình làm

- Số thẻ BHYT có hai mẫu: **10 chữ số** (thẻ mới) và **15 ký tự** (thẻ cũ). Hệ thống nhận cả hai và quy về 10 số BHXH khi gửi (cần xác nhận với Cục).
- Chưa biết ngày sinh đầy đủ thì **chặn kê đơn quốc gia** (không cho nhập tạm).
- Hình thức điều trị dùng danh mục MA_LOAI_KCB 13 mã (file của phòng khám); mã ngoại trú 01, 02, 05, 07, 08 bật sẵn. Còn cần Cục xác nhận giá trị số gửi lên (nhiều khả năng 1 đến 13).
- ICD-10: nạp 22 chương; **danh mục mã bệnh chi tiết phải nhập từ file CSV** (chưa có file đầy đủ). Phiếu khám chọn nhiều chẩn đoán, dòng đầu là chính.
- Chưa làm trong S3 (chuyển sang S4 cùng danh mục thuốc): bảng đơn vị tính, đường dùng.

