# TÀI LIỆU KỸ THUẬT TÍCH HỢP HỆ THỐNG ĐƠN THUỐC QUỐC GIA (DONTHUOCQUOCGIA.VN)

> **Hệ thống Đơn thuốc Quốc gia** (Bộ Y tế)  
> URL Cổng dịch vụ / API: `https://api.donthuocquocgia.vn` | `https://donthuocquocgia.vn`  
> Tài liệu tổng hợp và chuẩn hoá đầy đủ từ các tài liệu tích hợp API dành cho:
> 1. **Cơ sở khám chữa bệnh (CS KBCB) & Bác sĩ kê đơn**
> 2. **Cơ sở bán lẻ thuốc (Nhà thuốc / Quầy thuốc)**

---

## MỤC LỤC
- [I. TỔNG QUAN HỆ THỐNG VÀ KIẾN TRÚC TÍCH HỢP](#i-tổng-quan-hệ-thống-và-kiến-trúc-tích-hợp)
  - [1. Phân hệ Cơ sở khám chữa bệnh & Kê đơn](#1-phân-hệ-cơ-sở-khám-chữa-bệnh--kê-đơn)
  - [2. Phân hệ Nhà thuốc & Cung ứng](#2-phân-hệ-nhà-thuốc--cung-ứng)
- [II. QUY ĐỊNH CHUẨN MÃ ĐƠN THUỐC QUỐC GIA](#ii-quy-định-chuẩn-mã-đơn-thuốc-quốc-gia)
- [III. CHI TIẾT CÁC API PHÂN HỆ CƠ SỞ KHÁM CHỮA BỆNH & BÁC SĨ](#iii-chi-tiết-các-api-phân-hệ-cơ-sở-khám-chữa-bệnh--bác-sĩ)
  - [API 1 (Mục III): Đăng nhập Cơ sở Khám chữa bệnh](#api-1-mục-iii-đăng-nhập-cơ-sở-khám-chữa-bệnh)
  - [API 2 (Mục IV): Thêm bác sĩ vào Cơ sở Khám chữa bệnh](#api-2-mục-iv-thêm-bác-sĩ-vào-cơ-sở-khám-chữa-bệnh)
  - [API 3 (Mục V): Xóa bác sĩ khỏi Cơ sở Khám chữa bệnh](#api-3-mục-v-xóa-bác-sĩ-khỏi-cơ-sở-khám-chữa-bệnh)
  - [API 4 (Mục VI): Đăng nhập Bác sĩ](#api-4-mục-vi-đăng-nhập-bác-sĩ)
  - [API 5 (Mục VII): Gửi đơn thuốc điện tử lên hệ thống](#api-5-mục-vii-gửi-đơn-thuốc-điện-tử-lên-hệ-thống)
- [IV. CHI TIẾT CÁC API PHÂN HỆ NHÀ THUỐC / CƠ SỞ CUNG ỨNG](#iv-chi-tiết-các-api-phân-hệ-nhà-thuốc--cơ-sở-cung-ứng)
  - [Cơ chế xác thực cho Phần mềm Nhà thuốc](#cơ-chế-xác-thực-cho-phần-mềm-nhà-thuốc)
  - [API 6 (Mục VIII): Lấy thông tin đơn thuốc để bán](#api-6-mục-viii-lấy-thông-tin-đơn-thuốc-để-bán)
  - [API 7 (Mục IX): Cập nhật số lượng thuốc đã bán](#api-7-mục-ix-cập-nhật-số-lượng-thuốc-đã-bán)
  - [API 8 (Mục X): Cập nhật số lượng thuốc người bệnh trả lại](#api-8-mục-x-cập-nhật-số-lượng-thuốc-người-bệnh-trả-lại)
- [V. TỔNG KẾT MÃ LỖI VÀ LƯU Ý TRIỂN KHAI](#v-tổng-kết-mã-lỗi-và-lưu-ý-triển-khai)

---

## I. TỔNG QUAN HỆ THỐNG VÀ KIẾN TRÚC TÍCH HỢP

### 1. Phân hệ Cơ sở khám chữa bệnh & Kê đơn
Dành cho các phần mềm Quản lý bệnh viện (HIS), Quản lý phòng khám:
```
[Cơ sở KBCB] ---> API Đăng nhập CS KBCB ---> Nhận CS_TOKEN (Hạn 7 ngày)
                     |
                     +---> API Thêm bác sĩ (Kèm CS_TOKEN)
                     +---> API Xoá bác sĩ (Kèm CS_TOKEN)

[Bác sĩ kê đơn] -> API Đăng nhập Bác sĩ (Kèm Mã Bác sĩ + Mã CS KBCB) ---> Nhận BS_TOKEN (Hạn 7 ngày)
                     |
                     +---> API Gửi đơn thuốc (Kèm BS_TOKEN + Chữ ký số)
```

### 2. Phân hệ Nhà thuốc & Cung ứng
Dành cho các phần mềm Quản lý nhà thuốc (GPP):
- **Cơ chế xác thực**: Xác thực qua cặp khóa bí mật trong Header: `app-name` và `app-key` (do đơn vị vận hành hệ thống cấp riêng cho từng đơn vị phần mềm).
- **Quy trình luân chuyển đơn thuốc**:
```
[Nhà thuốc] --(GET đơn thuốc kèm app-name, app-key)--> Hệ thống Đơn thuốc Quốc gia
    |
    v (Bán thuốc thành công)
[Nhà thuốc] --(POST cập nhật số lượng bán: so_luong_ban > 0)--> Hệ thống Đơn thuốc Quốc gia
    |
    v (Bệnh nhân trả thuốc hoặc Huỷ hoá đơn)
[Nhà thuốc] --(POST cập nhật số lượng trả: so_luong_ban < 0)--> Hệ thống Đơn thuốc Quốc gia
```

---

## II. QUY ĐỊNH CHUẨN MÃ ĐƠN THUỐC QUỐC GIA

Mã đơn thuốc là định danh duy nhất của từng đơn thuốc trên toàn quốc. Hệ thống thông tin của CS KBCB phải tự động sinh mã theo đúng quy cách sau:

- **Độ dài**: Đúng **14 ký tự**.
- **Định dạng**: `xxxxxyyyyyyy-z`
- **Quy tắc thành phần**:
  1. `xxxxx` (5 ký tự đầu): **Mã bảo hiểm của cơ sở khám chữa bệnh** (nếu cơ sở chưa có mã BHYT thì phải đăng ký lấy mã trên cổng `donthuocquocgia.vn`).
  2. `yyyyyyy` (7 ký tự tiếp theo): **Mã đơn thuốc tự sinh**, gồm các ký tự từ `0-9` hoặc `a-z`.
  3. `-z` (2 ký tự cuối): Thể hiện loại đơn thuốc:
     - `-c`: Đơn thuốc chuẩn / thông thường.
     - `-n`: Đơn thuốc gây nghiện.
     - `-h`: Đơn thuốc hướng thần và tiền chất.
     - `-y`: Đơn thuốc y học cổ truyền.

---

## III. CHI TIẾT CÁC API PHÂN HỆ CƠ SỞ KHÁM CHỮA BỆNH & BÁC SĨ

---

### API 1 (Mục III): Đăng nhập Cơ sở Khám chữa bệnh

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Lấy `token` phiên làm việc của Cơ sở khám chữa bệnh. Token này bắt buộc phải có để thực hiện API Thêm bác sĩ và API Xóa bác sĩ.
- **Điều kiện**: Cơ sở KBCB đã được cấp Mã liên thông và Mật khẩu trên hệ thống Đơn thuốc Quốc gia.
- **Thời hạn Token**: Có hiệu lực trong **7 ngày**.

#### 2. Thông tin kỹ thuật
- **URL**: `https://api.donthuocquocgia.vn/api/auth/dang-nhap-co-so-kham-chua-benh`
- **Method**: `POST`
- **Header**:
  - `Content-Type: application/json`

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_lien_thong_co_so_kham_chua_benh": "CS12345",
  "password": "MatKhauCuaCoSo"
}
```

| Trường dữ liệu | Tên trường | Kiểu dữ liệu | Bắt buộc | Ghi chú |
| :--- | :--- | :---: | :---: | :--- |
| Mã liên thông CS KBCB | `ma_lien_thong_co_so_kham_chua_benh` | Chuỗi ký tự | **x** | Mã liên thông của cơ sở khám chữa bệnh |
| Mật khẩu | `password` | Chuỗi ký tự | **x** | Mật khẩu tài khoản cơ sở KBCB |

#### 4. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  - `Content-Type: application/json;charset=UTF-8`
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "token_type": "bearer"
  }
  ```
- **Thất bại (`422 Unprocessable Entity`)**:
  ```json
  {
    "message": "Mã liên thông cơ sở khám chữa bệnh hoặc mật khẩu không đúng"
  }
  ```

---

### API 2 (Mục IV): Thêm bác sĩ vào Cơ sở Khám chữa bệnh

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Gán liên kết bác sĩ vào danh sách hành nghề của Cơ sở khám chữa bệnh.
- **Điều kiện**: Bác sĩ đã có Mã liên thông được cấp trên Hệ thống Đơn thuốc Quốc gia. Cơ sở phải dùng token lấy từ API đăng nhập CS KBCB.

#### 2. Thông tin kỹ thuật
- **URL**: `https://api.donthuocquocgia.vn/api/v1/them-bac-si`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `Authorization: bearer {token}` *(Token của CS KBCB)*

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_lien_thong_bac_si": "BS001234"
}
```

| Trường dữ liệu | Tên trường | Kiểu dữ liệu | Kích thước | Bắt buộc | Ghi chú |
| :--- | :--- | :---: | :---: | :---: | :--- |
| Mã liên thông bác sĩ | `ma_lien_thong_bac_si` | Chuỗi ký tự | - | **x** | Mã liên thông bác sĩ kê đơn (được cấp bởi hệ thống đơn thuốc điện tử) |

#### 4. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  ```json
  {
    "success": "Bạn đã thêm bác sĩ thành công"
  }
  ```
- **Thất bại (`422 Unprocessable Entity`)**:
  ```json
  {
    "danh_sach_cac_loi": [ ... ]
  }
  ```

---

### API 3 (Mục V): Xóa bác sĩ khỏi Cơ sở Khám chữa bệnh

#### 1. Mục tiêu và điều kiện sử dụng
- **Mục tiêu**: Huỷ liên kết hành nghề của bác sĩ khỏi Cơ sở khám chữa bệnh (khi bác sĩ nghỉ việc hoặc chuyển viện).
- **Điều kiện**: Bác sĩ đã được thêm vào CS KBCB trước đó. Dùng token của CS KBCB.

#### 2. Thông tin kỹ thuật
- **URL**: `https://api.donthuocquocgia.vn/api/v1/xoa-bac-si`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `Authorization: bearer {token}` *(Token của CS KBCB)*

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_lien_thong_bac_si": "BS001234"
}
```

| Trường dữ liệu | Tên trường | Kiểu dữ liệu | Kích thước | Bắt buộc | Ghi chú |
| :--- | :--- | :---: | :---: | :---: | :--- |
| Mã liên thông bác sĩ | `ma_lien_thong_bac_si` | Chuỗi ký tự | - | **x** | Mã liên thông bác sĩ cần xoá khỏi cơ sở |

#### 4. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  ```json
  {
    "success": "Bạn đã xóa bác sĩ khỏi cơ sở khám chữa bệnh thành công"
  }
  ```
- **Thất bại (`422 Unprocessable Entity`)**:
  ```json
  {
    "danh_sach_cac_loi": [ ... ]
  }
  ```

---

### API 4 (Mục VI): Đăng nhập Bác sĩ

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Lấy `token` phiên làm việc của Bác sĩ để phục vụ việc gửi đơn thuốc điện tử lên hệ thống Đơn thuốc Quốc gia.
- **Điều kiện**: 
  - Bác sĩ đã có Mã liên thông và Mật khẩu.
  - Bác sĩ **đã được thêm vào Cơ sở KBCB tương ứng** (thông qua API Thêm bác sĩ).
- **Thời hạn Token**: Có hiệu lực trong **7 ngày**.

#### 2. Thông tin kỹ thuật
- **URL**: `https://api.donthuocquocgia.vn/api/auth/dang-nhap-bac-si`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_lien_thong_bac_si": "BS001234",
  "ma_lien_thong_co_so_kham_chua_benh": "CS12345",
  "password": "MatKhauCuaBacSi"
}
```

| Trường dữ liệu | Tên trường | Kiểu dữ liệu | Bắt buộc | Ghi chú |
| :--- | :--- | :---: | :---: | :--- |
| Mã liên thông bác sĩ | `ma_lien_thong_bac_si` | Chuỗi ký tự | **x** | Mã liên thông bác sĩ |
| Mã liên thông CS KBCB | `ma_lien_thong_co_so_kham_chua_benh` | Chuỗi ký tự | **x** | Mã liên thông cơ sở KBCB mà bác sĩ đã được gán vào |
| Mật khẩu | `password` | Chuỗi ký tự | **x** | Mật khẩu tài khoản bác sĩ |

#### 4. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "tocken_type": "bearer"
  }
  ```
- **Thất bại (`422 Unprocessable Entity`)**:
  ```json
  {
    "danh_sach_cac_loi": [
      "Bác sĩ chưa được thêm vào cơ sở khám chữa bệnh",
      "Mã liên thông hoặc mật khẩu không đúng"
    ]
  }
  ```

---

### API 5 (Mục VII): Gửi đơn thuốc điện tử lên hệ thống

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Đẩy toàn bộ dữ liệu đơn thuốc điều trị ngoại trú/nội trú lên Cơ sở dữ liệu Đơn thuốc Quốc gia.
- **Điều kiện**: Dùng `token` lấy được từ **API Đăng nhập bác sĩ** và ký số đầy đủ.

#### 2. Thông tin kỹ thuật
- **URL**: `https://api.donthuocquocgia.vn/api/v1/gui-don-thuoc`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `Authorization: bearer {token}` *(Token của Bác sĩ)*

#### 3. Cấu trúc JSON dữ liệu gửi lên mẫu
```json
{
  "loai_don_thuoc": "c",
  "ma_don_thuoc": "01234abc1234-c",
  "ho_ten_benh_nhan": "Nguyễn Văn A",
  "ma_dinh_danh_y_te": "1234567890",
  "ma_dinh_danh_cong_dan": "001090012345",
  "ngay_sinh_benh_nhan": "15/08/1990",
  "can_nang": 65,
  "gioi_tinh": 2,
  "ma_so_the_bao_hiem_y_te": "DN4010123456789",
  "thong_tin_nguoi_giam_ho": "Trần Thị B - SĐT: 0912345678 - Hà Nội",
  "dia_chi": "Số 123 Đường Giải Phóng, Phường Phương Mai, Quận Đống Đa, Hà Nội",
  "chan_doan": [
    {
      "ma_chan_doan": "J00",
      "ten_chan_doan": "Viêm mũi họng cấp (cảm thường)",
      "ket_luan": "Viêm họng cấp nghi do siêu vi"
    }
  ],
  "luu_y": "Uống sau khi ăn no",
  "hinh_thuc_dieu_tri": 1,
  "dot_dung_thuoc": [
    {
      "dot": 1,
      "tu_ngay": "11/11/2026",
      "den_ngay": "16/11/2026",
      "so_thang_thuoc": 0
    }
  ],
  "thong_tin_don_thuoc": [
    {
      "ma_thuoc": "VD-12345-19",
      "biet_duoc": "Paracetamol 500mg",
      "ten_thuoc": "Hapacol 500",
      "don_vi_tinh": "Viên",
      "so_luong": 10,
      "cach_dung": "Uống 1 viên khi sốt trên 38.5 độ C, cách 4-6 giờ"
    }
  ],
  "loi_dan": "Nghỉ ngơi, uống nhiều nước ấm",
  "so_dien_thoai_nguoi_kham_benh": "0987654321",
  "ngay_tai_kham": 5,
  "ngay_gio_ke_don": "2026-11-11 08:30:00",
  "signature": "MIIK... (Chuỗi ký số Base64)"
}
```

#### 4. Bảng mô tả chi tiết các trường dữ liệu đầu vào (27 trường)

| TT | Dữ liệu đầu vào | Tên trường | Kiểu dữ liệu | Kích thước | Bắt buộc | Ghi chú & Quy định nghiệp vụ |
| :-: | :--- | :--- | :---: | :---: | :---: | :--- |
| 1 | Loại đơn thuốc | `loai_don_thuoc` | `[c, h, n, y]` | 1 ký tự | **x** | `c`: Đơn cơ bản/chuẩn<br>`h`: Hướng thần & tiền chất<br>`n`: Đơn gây nghiện<br>`y`: Đơn y học cổ truyền |
| 2 | Mã đơn thuốc | `ma_don_thuoc` | Chuỗi | 14 ký tự | **x** | Khóa tra cứu duy nhất toàn quốc. Định dạng: `xxxxxyyyyyyy-z` |
| 3 | Họ tên bệnh nhân | `ho_ten_benh_nhan` | Chuỗi | 500 ký tự | **x** | Họ và tên bệnh nhân |
| 4 | Ngày sinh bệnh nhân | `ngay_sinh_benh_nhan` | Date (`d/m/Y`) | - | **x** | Định dạng `Ngày/Tháng/Năm` (VD: `15/08/1990`) |
| 5 | Mã định danh y tế | `ma_dinh_danh_y_te` | Chuỗi | 10 ký tự | | Mã định danh y tế duy nhất của bệnh nhân |
| 6 | Mã định danh công dân | `ma_dinh_danh_cong_dan`| Chuỗi số | 12 số | | Số CCCD/Định danh cá nhân do Bộ Công an cấp |
| 7 | Cân nặng | `can_nang` | Số | - | | Cân nặng bệnh nhân (kg) |
| 8 | Giới tính | `gioi_tinh` | Số | - | **x** | `1`: Chưa có thông tin<br>`2`: Giới tính Nam<br>`3`: Giới tính Nữ |
| 9 | Mã số thẻ BHYT | `ma_so_the_bao_hiem_y_te` | Chuỗi | 10 ký tự | | Mã số thẻ bảo hiểm y tế nếu có |
| 10 | Thông tin người giám hộ | `thong_tin_nguoi_giam_ho`| Chuỗi | 500 ký tự | **Điều kiện** | **Bắt buộc nếu bệnh nhân là trẻ dưới 72 tháng tuổi**. Gồm: Họ tên, Số điện thoại, địa chỉ người giám hộ |
| 11 | Địa chỉ bệnh nhân | `dia_chi` | Chuỗi | 500 ký tự | **x** | Địa chỉ thường trú hoặc tạm trú của bệnh nhân |
| 12 | Danh sách chẩn đoán | `chan_doan` | Array Object | - | **x** | Mỗi phần tử gồm:<br>- `ma_chan_doan` (hoặc `ma_benh`): Mã bệnh theo chuẩn ICD-10<br>- `ten_chan_doan` (hoặc `ten_benh`): Tên bệnh theo ICD-10<br>- `ket_luan`: Kết luận cụ thể của bác sĩ |
| 13 | Lưu ý | `luu_y` | Chuỗi | 2000 ký tự | | Lưu ý đặc biệt của bác sĩ đối với ca bệnh |
| 14 | Hình thức điều trị | `hinh_thuc_dieu_tri` | Số | - | **Điều kiện** | **Bắt buộc nếu `loai_don_thuoc` là `c`**. Danh mục hình thức điều trị do Bộ Y tế ban hành |
| 15 | Đợt dùng thuốc | `dot_dung_thuoc` | Array Object | - | **Điều kiện** | **Bắt buộc nếu `loai_don_thuoc` là `h`, `n` hoặc `y`**.<br>Gồm: `dot` (số thứ tự), `tu_ngay` (`d/m/Y`), `den_ngay` (`d/m/Y`), `so_thang_thuoc` (bắt buộc với thuốc YHCT) |
| 16 | Thông tin đơn thuốc | `thong_tin_don_thuoc` | Array Object | - | **x** | Danh sách các thuốc được kê đơn (chi tiết các trường 17-22) |
| 17 | Mã thuốc | `ma_thuoc` | Chuỗi | 20 ký tự | **x** | Mã thuốc theo Danh mục do Cục Quản lý Dược - Bộ Y tế cấp |
| 18 | Biệt dược | `biet_duoc` | Chuỗi | 500 ký tự | **x** | Biệt dược (hoạt chất chính). Với đơn YHCT: là tên dược liệu, vị thuốc cổ truyền |
| 19 | Tên thuốc | `ten_thuoc` | Chuỗi | 500 ký tự | **x** | Tên thương mại của thuốc kê đơn |
| 20 | Đơn vị tính | `don_vi_tinh` | Chuỗi | 500 ký tự | **x** | Đơn vị tính của thuốc (Viên, Gói, Chai, Lọ, Thang, ...) |
| 21 | Số lượng | `so_luong` | Số | - | **x** | Số lượng thuốc kê đơn theo đơn vị tính |
| 22 | Cách dùng | `cach_dung` | Chuỗi | 500 ký tự | **x** | Hướng dẫn đường dùng, liều dùng, khoảng thời gian dùng |
| 23 | Lời dặn | `loi_dan` | Chuỗi | 2000 ký tự | | Lời dặn bác sĩ. Với YHCT mô tả thêm cách sắc thuốc, cách uống thuốc |
| 24 | SĐT người khám bệnh | `so_dien_thoai_nguoi_kham_benh` | Chuỗi số | 12 số | | Số điện thoại liên lạc của bệnh nhân |
| 25 | Ngày tái khám | `ngay_tai_kham` | Số ngày | - | | Số ngày đến khám lại tính từ ngày kê đơn |
| 26 | Ngày giờ kê đơn | `ngay_gio_ke_don` | Datetime | - | **x** | Định dạng `Y-m-d H:i:s` (VD: `2026-11-11 14:30:00`) |
| 27 | Chữ ký số | `signature` | signature | - | **x** | Chuỗi chữ ký số điện tử hợp chuẩn của người kê đơn |

#### 5. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  ```json
  {
    "success": "Gửi đơn thuốc thành công"
  }
  ```
- **Thất bại (`422 Unprocessable Entity`)**:
  ```json
  {
    "danh_sach_cac_loi": [ ... ]
  }
  ```

---

## IV. CHI TIẾT CÁC API PHÂN HỆ NHÀ THUỐC / CƠ SỞ CUNG ỨNG

### Cơ chế xác thực cho Phần mềm Nhà thuốc
Phần mềm bán thuốc không dùng token đăng nhập theo phiên như bác sĩ mà sử dụng **cơ chế xác thực qua Header**:
- `app-name: {app-name}`
- `app-key: {app-key}`
> **Lưu ý**: Các đơn vị phát triển phần mềm nhà thuốc cần liên hệ đơn vị hỗ trợ vận hành hệ thống Đơn thuốc Quốc gia để được cấp 01 cặp `app-name` và `app-key` duy nhất và bảo mật.

---

### API 6 (Mục VIII): Lấy thông tin đơn thuốc để bán

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Nhà thuốc tra cứu và tải dữ liệu đơn thuốc điện tử từ CSDL Quốc gia về phần mềm để kiểm tra và thực hiện bán lẻ.
- **Yêu cầu**: Gửi kèm `app-name` và `app-key` hợp lệ.

#### 2. Thông tin kỹ thuật
- **URL**: `https://donthuocquocgia.vn/api/v1/thong-tin-don-thuoc/{ma_don_thuoc}`
- **Method**: `GET`
- **Path Parameter**: `{ma_don_thuoc}` (chuỗi 14 ký tự)
- **Headers**:
  - `Content-Type: application/json`
  - `app-name: {app-name}`
  - `app-key: {app-key}`

#### 3. Dữ liệu trả về (Response)
- **Thất bại (`404 Not Found`)**:
  ```json
  {
    "danh_sach_cac_loi": "Không tìm thấy đơn thuốc"
  }
  ```
- **Thành công (`200 OK`)**:
  - `Content-Type: application/json;charset=UTF-8`
  ```json
  {
    "ma_don_thuoc": "01234abc1234-c",
    "ho_ten_benh_nhan": "Nguyễn Văn A",
    "ngay_sinh_benh_nhan": "15/08/1990",
    "ma_dinh_danh_y_te": "1234567890",
    "loai_don_thuoc": "c",
    "hinh_thuc_dieu_tri": 1,
    "dia_chi": "Số 123 Giải Phóng, Hà Nội",
    "gioi_tinh": 2,
    "can_nang": 65,
    "ma_so_the_bao_hiem_y_te": "DN4010123456789",
    "thong_tin_don_thuoc": [
      {
        "ma_thuoc": "VD-12345-19",
        "biet_duoc": "Paracetamol 500mg",
        "ten_thuoc": "Hapacol 500",
        "don_vi_tinh": "Viên",
        "so_luong": 10,
        "cach_dung": "Uống 1 viên khi sốt"
      }
    ],
    "dot_dung_thuoc": [],
    "chan_doan": [
      {
        "ma_chan_doan": "J00",
        "ten_chan_doan": "Viêm mũi họng cấp",
        "ket_luan": "Cảm cúm"
      }
    ],
    "luu_y": "Uống sau ăn",
    "loi_dan": "Nghỉ ngơi",
    "ten_bac_si": "BS. Nguyễn Văn B",
    "ten_co_so_kham_chua_benh": "Bệnh viện Đa khoa Quốc tế ABC",
    "so_dien_thoai_co_so_kham_chua_benh": "02431234567",
    "ngay_gio_ke_don": "2026-11-11 08:30:00"
  }
  ```

---

### API 7 (Mục IX): Cập nhật số lượng thuốc đã bán

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Nhà thuốc cập nhật số lượng thuốc thực tế đã bán cho người bệnh theo mã đơn thuốc lên Đơn thuốc Quốc gia.
- **Tính năng thay thế thuốc**: Cho phép bán thuốc thay thế có cùng hoạt chất/công dụng tương tự (gửi kèm mã thuốc và tên thuốc thay thế tương ứng).

#### 2. Thông tin kỹ thuật
- **URL**: `https://donthuocquocgia.vn/api/v1/cap-nhat-don-thuoc`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `app-name: {app-name}`
  - `app-key: {app-key}`

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_don_thuoc": "01234abc1234-c",
  "thong_tin_thuoc": [
    {
      "ma_thuoc_da_ke_don": "VD-12345-19",
      "ma_thuoc": "VD-99999-20",
      "biet_duoc": "Paracetamol 500mg",
      "ten_thuoc": "Panadol 500mg",
      "don_vi_tinh": "Viên",
      "so_luong": 10,
      "so_luong_ban": 10,
      "cach_dung": "Uống 1 viên khi đau đầu"
    }
  ],
  "ma_dinh_danh_co_so_cung_ung_thuoc": "NT_001928",
  "ten_co_so_cung_ung_thuoc": "Nhà thuốc An Tâm 1",
  "so_dien_thoai_co_so_cung_ung_thuoc": "02838383838",
  "dia_chi_co_so_cung_ung_thuoc": "456 Nguyễn Trãi, Quận 5, TP.HCM",
  "ma_hoa_don": "HD202611110001"
}
```

#### 4. Bảng mô tả chi tiết các trường dữ liệu đầu vào (15 trường)

| TT | Dữ liệu đầu vào | Tên trường | Kiểu dữ liệu | Kích thước | Bắt buộc | Ghi chú |
| :-: | :--- | :--- | :---: | :---: | :---: | :--- |
| 1 | Mã đơn thuốc | `ma_don_thuoc` | Chuỗi | 14 ký tự | **x** | Mã đơn thuốc kéo về từ hệ thống |
| 2 | Thông tin thuốc | `thong_tin_thuoc` | Danh sách | - | **x** | Danh sách 1 hoặc nhiều thuốc được xuất bán |
| 3 | Mã thuốc đã kê đơn | `ma_thuoc_da_ke_don` | Chuỗi | 20 ký tự | **x** | Mã gốc của thuốc trong đơn thuốc kê về |
| 4 | Mã thuốc bán | `ma_thuoc` | Chuỗi | 20 ký tự | **x** | Mã thuốc thực tế bán (nếu bán thay thế thì gửi mã thuốc thay thế) |
| 5 | Biệt dược | `biet_duoc` | Chuỗi | 200 ký tự | **x** | Biệt dược / hoạt chất chính. Đối với YHCT là tên dược liệu |
| 6 | Tên thuốc | `ten_thuoc` | Chuỗi | 200 ký tự | **x** | Tên thuốc thực tế được bán (hoặc tên thuốc thay thế) |
| 7 | Đơn vị tính | `don_vi_tinh` | Chuỗi | 200 ký tự | **x** | Đơn vị tính của thuốc bán |
| 8 | Số lượng kê | `so_luong` | Số | - | **x** | Số lượng thuốc được bác sĩ kê trong đơn |
| 9 | Số lượng bán | `so_luong_ban` | Số | - | **x** | **Số lượng thực tế nhà thuốc bán cho bệnh nhân** |
| 10 | Cách dùng | `cach_dung` | Chuỗi | 200 ký tự | **x** | Cách dùng thuốc (gửi cách dùng của thuốc thay thế nếu có) |
| 11 | Mã định danh CS cung ứng | `ma_dinh_danh_co_so_cung_ung_thuoc` | Chuỗi | 200 ký tự | **x** | Mã định danh của nhà thuốc / quầy thuốc |
| 12 | Tên cơ sở cung ứng | `ten_co_so_cung_ung_thuoc` | Chuỗi | 2000 ký tự | **x** | Tên nhà thuốc / quầy thuốc |
| 13 | Số điện thoại CS cung ứng | `so_dien_thoai_co_so_cung_ung_thuoc` | Chuỗi số | 12 số | **x** | Số điện thoại liên hệ của nhà thuốc |
| 14 | Địa chỉ cơ sở cung ứng | `dia_chi_co_so_cung_ung_thuoc` | Chuỗi | 2000 ký tự | **x** | Địa chỉ kinh doanh của nhà thuốc |
| 15 | Mã hóa đơn | `ma_hoa_don` | Chuỗi | 20 ký tự | **x** | Mã số hóa đơn bán lẻ thuốc tại nhà thuốc |

#### 5. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  - `Content-Type: application/json;charset=UTF-8`
  ```json
  {
    "message": "Cập nhật đơn thuốc đã bán thành công"
  }
  ```
- **Thất bại**:
  - `404 Not Found`: Không tìm thấy đơn thuốc hoặc thông tin liên kết.
  - `422 Unprocessable Entity`: Dữ liệu không hợp lệ.
  ```json
  {
    "danh_sach_cac_loi": [ ... ]
  }
  ```

---

### API 8 (Mục X): Cập nhật số lượng thuốc người bệnh trả lại

#### 1. Mục đích và điều kiện sử dụng
- **Mục đích**: Nhà thuốc cập nhật số lượng thuốc do người bệnh trả lại hoặc thực hiện hủy/xóa hóa đơn bán lẻ thuốc đã bán trước đó.
- **Điều kiện**: Đơn thuốc đã được liên thông lên hệ thống và **có số lượng đã bán lớn hơn 0**.
- **Yêu cầu xác thực**: Gửi kèm `app-name` và `app-key` hợp lệ.

#### 2. Thông tin kỹ thuật
- **URL**: `https://donthuocquocgia.vn/api/v1/cap-nhat-don-thuoc`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `app-name: {app-name}`
  - `app-key: {app-key}`

#### 3. Dữ liệu gửi lên (Request Body)
```json
{
  "ma_don_thuoc": "01234abc1234-c",
  "thong_tin_thuoc": [
    {
      "ma_thuoc_da_ke_don": "VD-12345-19",
      "ma_thuoc": "VD-99999-20",
      "biet_duoc": "Paracetamol 500mg",
      "ten_thuoc": "Panadol 500mg",
      "don_vi_tinh": "Viên",
      "so_luong": 10,
      "so_luong_ban": -5,
      "cach_dung": "Uống 1 viên khi đau đầu"
    }
  ],
  "ma_dinh_danh_co_so_cung_ung_thuoc": "NT_001928",
  "ten_co_so_cung_ung_thuoc": "Nhà thuốc An Tâm 1",
  "so_dien_thoai_co_so_cung_ung_thuoc": "02838383838",
  "dia_chi_co_so_cung_ung_thuoc": "456 Nguyễn Trãi, Quận 5, TP.HCM",
  "ma_hoa_don": "HD202611110001"
}
```

#### 4. Bảng mô tả chi tiết dữ liệu đầu vào
> Cấu trúc trường dữ liệu tương đồng 100% với API Mục IX, tuy nhiên có **nguyên tắc nghiệp vụ quan trọng** tại trường `so_luong_ban`:

| TT | Dữ liệu đầu vào | Tên trường | Kiểu dữ liệu | Kích thước | Bắt buộc | Quy tắc nghiệp vụ đặc thù |
| :-: | :--- | :--- | :---: | :---: | :---: | :--- |
| 1 | Mã đơn thuốc | `ma_don_thuoc` | Chuỗi | 14 ký tự | **x** | Mã đơn thuốc đã liên thông |
| 2 | Thông tin thuốc | `thong_tin_thuoc` | Danh sách | - | **x** | Danh sách thuốc người bệnh trả |
| 3 | Mã thuốc đã kê đơn | `ma_thuoc_da_ke_don` | Chuỗi | 20 ký tự | **x** | Mã thuốc ban đầu trong đơn |
| 4 | Mã thuốc | `ma_thuoc` | Chuỗi | 20 ký tự | **x** | Mã thuốc đã bán nay nhận trả |
| 5 | Biệt dược | `biet_duoc` | Chuỗi | 200 ký tự | **x** | Hoạt chất / Biệt dược |
| 6 | Tên thuốc | `ten_thuoc` | Chuỗi | 200 ký tự | **x** | Tên thương mại của thuốc trả lại |
| 7 | Đơn vị tính | `don_vi_tinh` | Chuỗi | 200 ký tự | **x** | Đơn vị tính |
| 8 | Số lượng kê | `so_luong` | Số | - | **x** | Số lượng trong đơn gốc |
| 9 | **Số lượng thuốc trả lại** | `so_luong_ban` | **Số** | - | **x** | **BẮT BUỘC LÀ SỐ ÂM (< 0)**.<br>Giá trị tuyệt đối `\|so_luong_ban\|` phải **nhỏ hơn hoặc bằng số lượng đã bán** của đơn trước đó. |
| 10 | Cách dùng | `cach_dung` | Chuỗi | 200 ký tự | **x** | Cách dùng thuốc |
| 11 | Mã định danh CS cung ứng | `ma_dinh_danh_co_so_cung_ung_thuoc` | Chuỗi | 200 ký tự | **x** | Mã định danh cơ sở cung ứng |
| 12 | Tên cơ sở cung ứng | `ten_co_so_cung_ung_thuoc` | Chuỗi | 2000 ký tự | **x** | Tên cơ sở cung ứng |
| 13 | Số điện thoại CS cung ứng | `so_dien_thoai_co_so_cung_ung_thuoc` | Chuỗi số | 12 số | **x** | Số điện thoại cơ sở cung ứng |
| 14 | Địa chỉ cơ sở cung ứng | `dia_chi_co_so_cung_ung_thuoc` | Chuỗi | 2000 ký tự | **x** | Địa chỉ cơ sở cung ứng |
| 15 | Mã hóa đơn | `ma_hoa_don` | Chuỗi | 20 ký tự | **x** | Mã hóa đơn bán lẻ thuốc ban đầu |

#### 5. Dữ liệu trả về (Response)
- **Thành công (`200 OK`)**:
  - `Content-Type: application/json;charset=UTF-8`
  ```json
  {
    "message": "Cập nhật đơn thuốc đã bán thành công"
  }
  ```
- **Thất bại**:
  - `404 Not Found`: Không tìm thấy đơn thuốc hợp lệ.
  - `422 Unprocessable Entity`: Lỗi nghiệp vụ (chẳng hạn số lượng trả vượt quá số lượng đã bán).
  ```json
  {
    "danh_sach_cac_loi": [ ... ]
  }
  ```

---

## V. TỔNG KẾT MÃ LỖI VÀ LƯU Ý TRIỂN KHAI

### 1. Bảng đối chiếu mã trạng thái HTTP (Status Code)
| HTTP Code | Ý nghĩa trong hệ thống Đơn thuốc Quốc gia |
| :---: | :--- |
| **`200 OK`** | Xử lý thành công dữ liệu yêu cầu. |
| **`404 Not Found`** | Không tìm thấy tài nguyên (đơn thuốc không tồn tại trên hệ thống hoặc URL sai). |
| **`422 Unprocessable Entity`** | Lỗi dữ liệu đầu vào hoặc lỗi nghiệp vụ (sai định dạng, thiếu trường bắt buộc, tài khoản/mật khẩu sai, bác sĩ chưa gán vào viện, số lượng trả không hợp lệ...). |

### 2. Các điểm chốt chặn nghiệp vụ cần lưu ý
1. **Quy tắc Mã đơn thuốc (14 ký tự)**:
   - Cơ sở y tế phải đăng ký mã cơ sở KBCB (5 ký tự đầu) trên cổng quốc gia trước khi cấp mã đơn.
   - Luôn kết thúc bằng đuôi định loại đơn (`-c`, `-h`, `-n`, `-y`).
2. **Kê đơn cho trẻ em**:
   - Khi bệnh nhân là **trẻ dưới 72 tháng tuổi**, bắt buộc phải truyền thông tin người giám hộ (`thong_tin_nguoi_giam_ho`).
3. **Phân biệt xác thực giữa 2 phân hệ**:
   - **Bệnh viện / Bác sĩ**: Xác thực Bearer Token qua header `Authorization: bearer {token}`, token có thời hạn 7 ngày.
   - **Nhà thuốc**: Xác thực trực tiếp qua Header bảo mật `app-name` và `app-key` trên từng request.
4. **Cơ chế Thu hồi / Trả lại thuốc**:
   - Khi thực hiện trả lại thuốc hoặc xoá hoá đơn, tái sử dụng endpoint `/api/v1/cap-nhat-don-thuoc` nhưng bắt buộc truyền `so_luong_ban` là **giá trị âm** (ví dụ `-5`, `-10`).
