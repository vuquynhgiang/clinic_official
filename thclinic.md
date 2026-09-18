# TỔNG QUAN KIẾN TRÚC & PHƯƠNG ÁN CHUYỂN ĐỔI HỆ THỐNG (TH CLINIC)

## 1. Giới thiệu chung
Hệ thống hiện tại là một ứng dụng quản lý phòng khám (TH Clinic) chuyên về siêu âm, được xây dựng trên nền tảng **AppSheet** (No-code/Low-code platform của Google). 
Hệ thống xử lý quy trình khám chữa bệnh khép kín bao gồm: quản lý thông tin bệnh nhân, quản lý kho thuốc, ghi nhận giao dịch khám/siêu âm, và tự động kết xuất phiếu kết quả.

## 2. Các thành phần kiến trúc hiện tại (Architecture Components)
*   **Frontend (Giao diện người dùng):** Giao diện Web và Mobile do AppSheet tự động sinh ra.
*   **Database (Cơ sở dữ liệu):** Sử dụng **Google Sheets** làm cơ sở dữ liệu quan hệ (Relational DB).
*   **File Storage (Lưu trữ file/hình ảnh):** Sử dụng **Google Drive** để lưu hình ảnh siêu âm và file PDF kết quả.
*   **Backend Logic & Automation:** Sử dụng engine của AppSheet để xử lý tính toán (Formulas) và tự động hóa (Bots).

---

## 3. Lược đồ Dữ liệu (Data Schema) & Chuyển đổi Logic
Hệ thống bao gồm 5 bảng (Tables) chính. Điểm cốt lõi khi chuyển đổi sang Web/SQL là **loại bỏ các cột dữ liệu trùng lặp (Dereference)** và thay thế bằng truy vấn `JOIN` hoặc tính toán Backend/Frontend.

### 3.1. Bảng `Patients` (Bệnh nhân)
*   **Chức năng:** Quản lý thông tin định danh và hồ sơ cá nhân của bệnh nhân.
*   **Phân tích & Chuyển đổi công thức:**
    *   `Hồ sơ bệnh án` `[Formula: REF_ROWS("Transactions", "Patients_id")]`: Bỏ cột ảo này. Dùng truy vấn API qua quan hệ 1-N: `SELECT * FROM Transactions WHERE Patients_id = ?`.
    *   `MobilePhone` `[Formula: "0" & TEXT([Phone])]`: Xử lý Format chuỗi (thêm số 0) ngay tại Frontend lúc nhập liệu.

### 3.2. Bảng `Medicines` (Danh mục thuốc)
*   **Chức năng:** Quản lý danh mục thuốc, vật tư, giá bán và thông tin tồn kho.
*   **Phân tích & Chuyển đổi công thức:**
    *   `Giá bán` `[Formula: round([Unit Price])]`: SQL: `ROUND(unit_price)` hoặc tính toán ở Backend trước khi lưu.
    *   `RemindExpDate` `[Formula: TOTALHOURS([Expired Date] - TODAY())/24]`: Không lưu cứng. Truy vấn SQL bằng `DATEDIFF(expired_date, CURRENT_DATE)` để hiển thị cảnh báo đỏ trên Frontend.
    *   `ChangedTime` `[Formula: NOW()]`: Thiết lập SQL: `ON UPDATE CURRENT_TIMESTAMP`.

### 3.3. Bảng `Transactions` (Giao dịch / Lượt khám)
*   **Chức năng:** Bảng cốt lõi (Core Table) lưu trữ thông tin của một lần thăm khám/siêu âm.
*   **Phân tích & Chuyển đổi công thức:**
    *   **[QUAN TRỌNG] Các cột Dereference:** `Address`, `DayOfBirth`, `Name`, `Gender`, `Phone` đang kéo từ bảng Patients sang ➔ **Bỏ hoàn toàn khỏi Database mới**. Khi cần hiển thị, sử dụng lệnh `JOIN` với bảng `Patients`.
    *   `TranID` `[Formula: IF(ISBLANK(...))]`: Sử dụng `AUTO_INCREMENT` của cơ sở dữ liệu hoặc Backend tự sinh mã giao dịch.
    *   `Entryperson` `[Formula: USEREMAIL()]`: Backend tự trích xuất `User_ID` từ Token của người đang đăng nhập.
    *   `Month` & `Year` `[Formula: MONTH([Date]) / YEAR([Date])]`: Không lưu cứng. Sử dụng hàm thời gian của SQL (`MONTH()`, `YEAR()`) khi cần làm báo cáo thống kê.
    *   `MedicalPrice` `[Formula: SUM([Related MedicineTrans][price])]`: Tính tổng thông qua truy vấn `SUM()` kết hợp `GROUP BY` đơn thuốc.
    *   `Total Price` `[Formula: [Price] + [MedicalPrice]]`: Frontend/Backend tự tính tổng tiền khám + tiền thuốc trước khi chốt đơn lưu vào DB.
    *   `File` `[Formula: CONCATENATE("Reports/", ...)]`: Backend nối chuỗi định dạng tên file tương ứng.

### 3.4. Bảng `MedicineTrans` (Chi tiết đơn thuốc)
*   **Chức năng:** Bảng trung gian lưu chi tiết dòng (Line items) các thuốc được kê.
*   **Phân tích & Chuyển đổi công thức:**
    *   `unit price` `[Formula: LOOKUP([medicines_id], ...)]`: Khi người dùng chọn thuốc ở Frontend, gọi API lấy giá điền sẵn vào Form. Backend validate lại tính hợp lệ.
    *   `price` `[Formula: [quantity]*[unit price]]`: Frontend tính toán tức thời (auto-fill). Backend kiểm tra lại phép nhân trước khi lưu.

### 3.5. Bảng `Config` (Cấu hình)
*   **Phân tích & Chuyển đổi công thức:**
    *   `Date` `[Formula: TODAY() + 1]`: SQL: `CURRENT_DATE + INTERVAL 1 DAY`.
    *   `Count` `[Formula: COUNT([Notification])]`: SQL: `SELECT COUNT(*) FROM Transactions WHERE...`.

---

## 4. Luồng Tự động hóa (Automation Workflow - Kết xuất PDF)
*   **Cơ chế hiện tại (AppSheet Bot):**
    *   **Trigger:** Dữ liệu bảng `Transactions` có sự thay đổi (`Adds`/`Updates`) tại cột `ChangedTime`.
    *   **Action:** Print Report (Tạo file PDF) từ một Template Google Docs (chia làm 2 cột: Cột chữ mô tả và Cột hình ảnh).
    *   **Lưu trữ:** Đẩy file vào thư mục `Reports/` với định danh `[Name] - L[TranID].pdf`.
*   **Phương án kiến trúc mới (Web/App):**
    *   Chuyển đổi thành luồng **Webhook Trigger**. Khi người dùng bấm "Lưu & In", Backend sẽ bắn dữ liệu (JSON) sang hệ thống Automation (như n8n) hoặc thư viện xử lý nội bộ.
    *   Map dữ liệu JSON vào một **HTML/Tailwind CSS Template** để đảm bảo dàn layout 2 cột pixel-perfect.
    *   Render từ HTML sang PDF và lưu trữ lên Cloud Storage (S3/GCS), trả về public URL cho người dùng tải/in.

## 5. Tổng kết
Việc chuyển đổi sang kiến trúc Web/SQL độc lập sẽ giúp Database **giảm tải khoảng 40% dung lượng** nhờ loại bỏ các "Cột ảo" (Virtual Columns) và dữ liệu lặp lại. Hệ thống mới sẽ linh hoạt, tốc độ xử lý nhanh hơn, không bị giới hạn số dòng dữ liệu như Google Sheets, và đặc biệt là UI/UX cùng luồng in PDF có thể được tùy biến mạnh mẽ, độc lập khỏi hệ sinh thái AppSheet.