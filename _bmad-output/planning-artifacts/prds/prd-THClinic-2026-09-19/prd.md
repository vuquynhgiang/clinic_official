---
title: "PRD: TH Clinic Web"
status: final
created: 2026-09-19
updated: 2026-09-19
language: vi
source_brief: ../../briefs/brief-THClinic-2026-09-19/brief.md
---

# PRD: TH Clinic Web

## 0. Mục đích tài liệu

Tài liệu này định nghĩa yêu cầu sản phẩm để xây dựng TH Clinic Web thành hệ thống vận hành chính thức, thay thế hoàn toàn AppSheet/Google Sheets cho một phòng khám nhỏ. PRD là đầu vào cho UX, kiến trúc, chia epic/story, kiểm thử nghiệm thu và kế hoạch cutover. Các yêu cầu chức năng có mã ổn định `FR-N`; yêu cầu phi chức năng có mã `NFR-N`. Chi tiết kỹ thuật hiện trạng và các ràng buộc triển khai được tách sang [addendum.md](addendum.md).

## 1. Tầm nhìn và luận điểm sản phẩm

TH Clinic Web hợp nhất hồ sơ bệnh nhân, lượt khám và siêu âm, kê toa, phát thuốc, tồn kho theo lô/hạn dùng, doanh thu, cảnh báo và in tài liệu vào một quy trình duy nhất. Chủ phòng khám có thể hoàn thành toàn bộ ngày làm việc trên Web mà không phải chuyển qua AppSheet hoặc đối chiếu thủ công nhiều bảng tính.

Luận điểm sản phẩm là: với quy mô một bác sĩ, 4–5 lượt khám mỗi ngày và khoảng 100 loại thuốc, giá trị không nằm ở số lượng tính năng lớn mà ở một chuỗi nghiệp vụ khép kín, dễ kiểm chứng và không làm mất dấu lịch sử. Vì vậy, mọi hành vi làm thay đổi tiền hoặc tồn kho đều có trạng thái xác nhận, dấu vết kiểm toán và cơ chế điều chỉnh thay vì ghi đè quá khứ.

Web trở thành nguồn sự thật duy nhất sau một lần Cutover toàn hệ thống. Đây là quyết định mới thay cho định hướng chuyển từng module trong Product Brief: các release A/B được xây và chạy thử trên dữ liệu thử hoặc bản sao production chỉ đọc; AppSheet vẫn là nguồn production cho tới cửa sổ Cutover. AppSheet chỉ được đóng băng sau khi Web đạt đủ phạm vi chức năng, dữ liệu được di chuyển và đối soát, backup/restore được kiểm chứng, và chủ phòng khám ký nghiệm thu.

## 2. Người dùng và công việc cần hoàn thành

### 2.1 Người dùng chính

**Bác sĩ/chủ phòng khám** là người dùng vận hành duy nhất trong V1, đồng thời thực hiện tiếp nhận bệnh nhân, khám/siêu âm, kê toa, phát thuốc, nhập kho và xem báo cáo.

### 2.2 Jobs To Be Done

- Khi bệnh nhân đến khám, tạo hoặc tìm đúng hồ sơ và xem được lịch sử liên quan trong vài thao tác.
- Ghi nhận một lượt khám/siêu âm, kê toa, chốt doanh thu và in tài liệu mà không nhập lại dữ liệu.
- Biết chính xác còn bao nhiêu thuốc ở từng vị trí, thuộc lô nào và sắp hết hạn khi nào.
- Nhập, phát, hoàn, điều chỉnh hoặc kiểm kê thuốc mà vẫn truy được lý do của mọi thay đổi.
- Cuối ngày/tháng, xem doanh thu và tồn kho khớp với các giao dịch đã chốt.
- Ngừng dùng AppSheet mà không mất dữ liệu hoặc gián đoạn vận hành phòng khám.

### 2.3 Ngoài đối tượng V1

V1 chỉ phục vụ chủ phòng khám/bác sĩ; các nhóm người dùng và tích hợp không phục vụ được liệt kê tại §8.

### 2.4 Hành trình chính

- **UJ-1 — Bác sĩ hoàn thành một lượt khám.** Bác sĩ đăng nhập, tìm hoặc tạo bệnh nhân, mở lượt khám mới, ghi thông tin khám/siêu âm, lập toa và xem tổng tiền. Khi xác nhận chốt, hồ sơ trở thành bản ghi lịch sử và doanh thu được ghi nhận. Bác sĩ in phiếu cần thiết và chuyển sang bước phát thuốc.
- **UJ-2 — Bác sĩ phát thuốc an toàn.** Từ toa đã chốt, hệ thống đề xuất lô theo FEFO, có thể chia qua nhiều lô nếu cần. Bác sĩ kiểm tra và xác nhận phát; hệ thống chỉ ghi xuất kho khi toàn bộ số lượng hợp lệ và đủ tồn.
- **UJ-3 — Bác sĩ sửa toa đã phát.** Bác sĩ mở toa đã phát, chọn “Điều chỉnh”, nhập lý do và tạo phiên bản mới. Hệ thống hiển thị chênh lệch tiền và thuốc, rồi tạo một Hồ sơ điều chỉnh. Phần giảm chỉ giảm doanh thu theo số thuốc thực tế đã nhận lại và chấp nhận hoàn; phần tăng chỉ tăng doanh thu theo số thuốc thực tế đã phát thêm. Nếu chỉ đổi hướng dẫn dùng, không phát sinh biến động tiền hoặc kho. Phiên bản cũ và Bút toán kho cũ vẫn nguyên vẹn.
- **UJ-4 — Bác sĩ nhập và kiểm kê thuốc.** Bác sĩ quét/chọn thuốc, lô, hạn dùng, số lượng và vị trí trong phiên nhập. Khi đóng phiên, hệ thống ghi ledger đúng một lần. Khi kiểm kê có chênh lệch, bác sĩ nhập số thực tế và lý do; hệ thống tạo giao dịch điều chỉnh.
- **UJ-5 — Chủ phòng khám kiểm soát ngày làm việc.** Bác sĩ xem dashboard doanh thu, giao dịch chưa hoàn tất, tồn thấp và thuốc sắp hết hạn. Các số liệu có thể truy ngược về lượt khám hoặc giao dịch kho tạo ra chúng.

## 3. Thuật ngữ chuẩn

- **Bệnh nhân** — Người được khám; có một hồ sơ và nhiều Lượt khám.
- **Lượt khám** — Một lần cung cấp dịch vụ cho Bệnh nhân; chứa nội dung khám/siêu âm, Toa thuốc, khoản thu và tài liệu in.
- **Toa thuốc** — Danh sách thuốc và số lượng thuộc một Lượt khám; có phiên bản và trạng thái.
- **Chốt lượt khám** — Xác nhận nội dung nghiệp vụ, khóa phiên bản hiện tại và ghi nhận doanh thu.
- **Phát thuốc** — Xác nhận giao thuốc theo Toa thuốc và tạo các Bút toán kho xuất.
- **Điều chỉnh toa** — Tạo phiên bản mới sau khi Toa thuốc đã chốt hoặc đã phát; không sửa phiên bản lịch sử.
- **Danh mục thuốc** — Dữ liệu chuẩn của thuốc, đơn vị cơ sở, quy cách, barcode, giá và ngưỡng tồn.
- **Lô thuốc** — Một lô của một thuốc với số lô và hạn dùng xác định.
- **Vị trí** — Nơi vật lý chứa thuốc theo cấu trúc Kho → Kệ → Tầng.
- **Phiên nhập kho** — Nhóm các dòng thuốc được tiếp nhận cùng một lần và chỉ được đóng một lần về mặt nghiệp vụ.
- **Bút toán kho** — Bản ghi append-only biểu diễn một biến động tăng/giảm tồn của thuốc, lô và vị trí.
- **Số dư tồn** — Tổng số lượng khả dụng được suy ra/cập nhật từ Bút toán kho trong cùng giao dịch nguyên tử.
- **FEFO** — Ưu tiên phát lô có hạn dùng gần nhất còn hợp lệ trước.
- **Doanh thu ghi nhận** — Tổng tiền của phiên bản Lượt khám đã chốt, bao gồm các điều chỉnh sau đó.
- **Phiên bản lượt khám** — Bản bất biến của nội dung lâm sàng và tài chính tại một lần xác nhận; phiên bản mới thay thế hiệu lực nhưng không xóa phiên bản cũ.
- **Phiên bản toa thuốc** — Bản bất biến của các dòng Toa thuốc, giá và quy đổi tại một lần xác nhận.
- **Lần thực hiện thuốc** — Một lần phát thêm hoặc nhận hoàn thực tế; có thể hoàn thành từng phần và là sự kiện làm thay đổi tồn kho.
- **Hồ sơ điều chỉnh** — Yêu cầu thay đổi một Lượt khám/Toa thuốc đã chốt; chứa một hoặc nhiều nghĩa vụ phát thêm/nhận hoàn và chỉ có một hồ sơ mở cho mỗi Toa thuốc.
- **Đang chờ xử lý** — Hồ sơ điều chỉnh đã duyệt nhưng chưa có nghĩa vụ nào hoàn tất.
- **Hoàn thành một phần** — Ít nhất một phần nghĩa vụ đã hoàn tất nhưng vẫn còn số lượng chờ xử lý.
- **Điểm không thể quay lại** — Thời điểm Web mở quyền ghi production đầu tiên; sau mốc này sự cố được xử lý bằng restore/forward-fix trên Web, không quay về ghi AppSheet.
- **Cutover** — Thời điểm ngừng ghi AppSheet và đưa Web thành nguồn sự thật duy nhất.
- **P0** — Sự cố làm mất/sai dữ liệu, lộ dữ liệu sức khỏe, không thể vận hành phòng khám hoặc tạo sai tồn/doanh thu mà chưa có biện pháp kiểm soát an toàn.
- **P1** — Sự cố làm hỏng một luồng nghiệp vụ chính hoặc cho kết quả sai nhưng còn biện pháp vận hành tạm thời được phê duyệt.

## 4. Quyết định sản phẩm nền tảng

1. Lượt khám ở trạng thái nháp không làm thay đổi doanh thu hoặc tồn kho.
2. Chốt lượt khám ghi nhận doanh thu và khóa phiên bản hiện tại.
3. Phát thuốc là một xác nhận riêng sau chốt; chỉ bước này mới tạo Bút toán kho xuất.
4. Sau khi chốt, mọi sửa đổi tạo Phiên bản lượt khám/Phiên bản toa thuốc mới và Hồ sơ điều chỉnh; không ghi đè lịch sử.
5. Sau khi phát, phần chênh lệch giảm chỉ làm giảm Doanh thu ghi nhận khi thuốc thực tế được nhận lại và chấp nhận hoàn; phần chênh lệch tăng chỉ làm tăng Doanh thu ghi nhận khi thuốc thực tế được phát thêm. Thuốc nhận lại không đủ điều kiện bán vẫn có thể được hoàn tiền nhưng phải đi qua khu vực không khả dụng/hủy, không quay vào tồn bán được.
6. Bút toán kho là append-only; sai sót được sửa bằng bút toán bù trừ có tham chiếu và lý do.
7. Mỗi Toa thuốc chỉ có tối đa một Hồ sơ điều chỉnh đang mở; hồ sơ mới bị chặn cho tới khi hồ sơ cũ hoàn tất hoặc bị hủy có lý do.
8. Web là nguồn sự thật duy nhất sau Cutover toàn hệ thống. Không duy trì ghi kép AppSheet/Web trong vận hành chính thức.
9. Kế hoạch tồn kho AppSheet cũ chỉ là nguồn nghiệp vụ/test case; không triển khai mới các Bot ghi ledger, cập nhật tồn hoặc tự động xuất kho trên AppSheet.

## 5. Yêu cầu chức năng

### 5.1 Đăng nhập, phiên làm việc và kiểm toán

#### FR-1: Đăng nhập an toàn

Bác sĩ có thể đăng nhập, đăng xuất và đổi mật khẩu để truy cập dữ liệu phòng khám.

**Hệ quả kiểm thử được:**
- Người chưa đăng nhập không thể mở trang nghiệp vụ hoặc tải tài liệu bệnh nhân.
- Sau thời gian không hoạt động cấu hình trước, hệ thống yêu cầu xác thực lại.
- Mật khẩu không được hiển thị hoặc lưu dưới dạng có thể đọc lại.

#### FR-2: Nhật ký thao tác quan trọng

Hệ thống ghi người thực hiện, thời điểm, hành động và đối tượng cho các thao tác chốt, phát thuốc, điều chỉnh, hủy, nhập kho, kiểm kê, sửa hồ sơ và Cutover.

**Hệ quả kiểm thử được:**
- Nhật ký không thể sửa hoặc xóa từ giao diện vận hành.
- Có thể truy từ một Lượt khám hoặc Bút toán kho về hành động tạo ra nó.

### 5.2 Bệnh nhân và hồ sơ bệnh

#### FR-3: Tìm và quản lý Bệnh nhân

Bác sĩ có thể tìm Bệnh nhân theo tên, số điện thoại hoặc mã hồ sơ; tạo mới và cập nhật thông tin hành chính. Dữ liệu tối thiểu gồm mã hồ sơ tự sinh, họ tên, giới tính, ngày sinh hoặc năm sinh; số điện thoại, địa chỉ và ghi chú là tùy chọn.

**Hệ quả kiểm thử được:**
- Kết quả tìm kiếm trả về các trường đủ để tránh chọn nhầm người.
- Khi tạo hồ sơ có dấu hiệu trùng tên và số điện thoại, hệ thống cảnh báo trước khi lưu.
- Số điện thoại được giữ nguyên giá trị nguồn để đối soát và có thêm dạng chuẩn hóa chuỗi (`0…`/`+84…`) cho tìm kiếm; dữ liệu mơ hồ không được tự suy diễn.
- Thay đổi dữ liệu hành chính được ghi Nhật ký thao tác quan trọng.

#### FR-4: Xem lịch sử Bệnh nhân

Bác sĩ có thể xem các Lượt khám theo thời gian và mở lại nội dung, Toa thuốc, tài liệu đã in của từng lần.

**Hệ quả kiểm thử được:**
- Lịch sử không thay đổi khi Danh mục thuốc hoặc giá hiện tại được cập nhật.
- Mỗi Lượt khám hiển thị rõ trạng thái và phiên bản có hiệu lực.

#### FR-5: Quản lý tệp và ảnh y khoa

Bác sĩ có thể đính kèm, xem và gỡ tệp/ảnh ở Lượt khám còn nháp; sau khi chốt, thay đổi phải đi qua Điều chỉnh lượt khám. `[ASSUMPTION: V1 hỗ trợ tối đa 10 ảnh hoặc tệp trên một Lượt khám, mỗi tệp không quá 15 MB.]`

**Hệ quả kiểm thử được:**
- Tệp chỉ truy cập được sau khi đăng nhập.
- Tệp bị gỡ khỏi phiên bản mới không làm mất tệp gắn với phiên bản lịch sử.

### 5.3 Lượt khám, siêu âm và tài liệu

#### FR-6: Tạo và lưu nháp Lượt khám

Bác sĩ có thể tạo Lượt khám từ một Bệnh nhân, lưu nháp nhiều lần và tiếp tục sau.

**Hệ quả kiểm thử được:**
- Lượt khám nháp không xuất hiện trong Doanh thu ghi nhận.
- Rời trang sau khi có thay đổi chưa lưu phải có cảnh báo.

#### FR-7: Ghi nội dung khám và siêu âm

Bác sĩ có thể ghi tối thiểu lý do khám, triệu chứng, dấu hiệu khám, chẩn đoán, kết luận và khuyến nghị. Mẫu siêu âm có tối thiểu loại siêu âm, chỉ định, mô tả/phát hiện, số đo theo mẫu, kết luận, khuyến nghị và ảnh đính kèm. Danh sách mẫu hiện dùng trên AppSheet phải được chủ phòng khám duyệt trong ma trận tương đương chức năng trước khi UX Release B được nghiệm thu.

**Hệ quả kiểm thử được:**
- Trường bắt buộc của mẫu phải hoàn tất trước khi chốt.
- Nội dung của phiên bản đã chốt vẫn đọc được sau khi mẫu được cập nhật.
- Mỗi mẫu có phiên bản; Lượt khám đã chốt tham chiếu đúng phiên bản mẫu đã sử dụng.

#### FR-8: Chốt Lượt khám

Bác sĩ có thể xem bản tóm tắt và xác nhận Chốt lượt khám; hệ thống lưu snapshot nội dung, giá và tổng tiền của phiên bản đó.

**Hệ quả kiểm thử được:**
- Chốt thất bại không được ghi một phần doanh thu hoặc một phần phiên bản.
- Gửi lại cùng một lệnh chốt không tạo doanh thu trùng.
- Sau khi chốt, các trường của phiên bản không còn sửa trực tiếp.

#### FR-9: Điều chỉnh hoặc hủy Lượt khám đã chốt

Bác sĩ có thể tạo Phiên bản lượt khám điều chỉnh hoặc vô hiệu hóa nghiệp vụ có lý do; hệ thống giữ các phiên bản. Vô hiệu hóa hồ sơ lâm sàng, giảm doanh thu, hoàn tiền và thu hồi thuốc là các hành động riêng, không tự động kéo tất cả về 0.

**Hệ quả kiểm thử được:**
- Người dùng thấy rõ dữ liệu trước, sau và phần chênh lệch trước khi xác nhận.
- Nếu Toa thuốc đã phát, hủy hoặc giảm thuốc tạo Hồ sơ điều chỉnh theo FR-28–FR-29; phần thuốc không thu hồi được không được tự động giảm doanh thu.
- Không thể xóa cứng Lượt khám đã chốt.

#### FR-10: In và tải tài liệu

Bác sĩ có thể bấm `Tạo phiếu in`/`In phiếu khám` trên phiếu khám mới để Web điền dữ liệu vào template đã duyệt, xem trước và in; không cần AppSheet Bot hoặc trigger nền. Bác sĩ cũng có thể tải PDF kết quả khám/siêu âm, Toa thuốc và phiếu thu từ phiên bản đã chốt. Mỗi artifact được tạo/lưu gắn với đúng Phiên bản lượt khám và có trạng thái `PENDING`, `READY` hoặc `FAILED`.

**Hệ quả kiểm thử được:**
- PDF hiển thị đúng Bệnh nhân, ngày, nội dung, phiên bản, tiền và thuốc tại thời điểm chốt.
- Template phiếu khám hiện dùng phải map được các placeholder `Revisit`, `Name`, `Gender`, `Address`, `DayofBirth`, `Diagnosis`, `Phone`, `Description`, `Picture`, `Conclusion`, `Date`, `Signature`.
- Artifact `READY` là bất biến; in lại trả đúng file đã phát hành, không render lại bằng mẫu mới.
- Retry tạo PDF cùng phiên bản không sinh nhiều artifact; lỗi hiển thị nguyên nhân có thể xử lý và cho phép retry.
- Mẫu phiếu chữ–hình hiện có phải khớp bộ file chuẩn do chủ phòng khám duyệt trước Release B.

### 5.4 Danh mục thuốc, đơn vị, barcode và vị trí

#### FR-11: Quản lý Danh mục thuốc

Bác sĩ có thể tạo, sửa, ngừng sử dụng thuốc; cấu hình tên, hoạt chất/thông tin mô tả, đơn vị cơ sở, giá bán, ngưỡng tồn và trạng thái.

**Hệ quả kiểm thử được:**
- Thuốc đã có lịch sử không thể xóa cứng.
- Thuốc ngừng sử dụng không được thêm vào giao dịch mới nhưng vẫn hiển thị trong lịch sử.

#### FR-12: Quản lý quy cách và quy đổi đơn vị

Mỗi thuốc có một đơn vị cơ sở; Bác sĩ có thể cấu hình các quy cách như viên, vỉ, hộp cùng hệ số quy đổi dương và thời gian hiệu lực.

**Hệ quả kiểm thử được:**
- Mọi biến động tồn được quy đổi và lưu theo đơn vị cơ sở.
- Thay đổi quy cách không làm đổi số lượng của giao dịch lịch sử.
- Hệ thống không cho phép hệ số bằng không, âm hoặc tạo chuỗi quy đổi mâu thuẫn.

#### FR-13: Quản lý và quét barcode

Bác sĩ có thể gán một hoặc nhiều barcode cho thuốc/quy cách và dùng máy quét hoạt động như bàn phím để chọn nhanh thuốc.

**Hệ quả kiểm thử được:**
- Một barcode đang hiệu lực không thể thuộc hai thuốc/quy cách.
- Barcode không nhận diện được hiển thị lỗi và không tự chọn thuốc gần giống.

#### FR-14: Quản lý Vị trí

Bác sĩ có thể quản lý cấu trúc một Kho, một Kệ và bốn Tầng, in/đọc mã vị trí và ngừng sử dụng Vị trí khi không còn tồn.

**Hệ quả kiểm thử được:**
- Không thể ngừng sử dụng Vị trí còn Số dư tồn khác 0.
- Vị trí ngừng sử dụng không nhận giao dịch mới nhưng vẫn hiển thị trong lịch sử.

#### FR-15: Quản lý Lô thuốc và hạn dùng

Hệ thống phân biệt tồn theo thuốc, Lô thuốc và Vị trí; cảnh báo số lô trùng với dữ liệu không tương thích.

**Hệ quả kiểm thử được:**
- Lô không có hạn dùng hợp lệ không được dùng để phát thuốc.
- Cùng thuốc và số lô nhưng hạn dùng khác phải bị chặn để xử lý xung đột; không chỉ cảnh báo rồi tiếp tục.
- Sửa thông tin Lô thuốc đã có giao dịch phải có xác nhận và Nhật ký thao tác quan trọng.

### 5.5 Nhập kho, tồn kho và kiểm kê

#### FR-16: Lập Phiên nhập kho

Bác sĩ có thể tạo Phiên nhập kho nháp, thêm nhiều dòng thuốc/lô/hạn dùng/quy cách/số lượng/vị trí và sửa trước khi đóng.

**Hệ quả kiểm thử được:**
- Dòng nháp không làm thay đổi Số dư tồn.
- Số lượng sau quy đổi phải lớn hơn 0 và hạn dùng phải hợp lệ.
- Phiên có trạng thái `DRAFT`, `CLOSING`, `CLOSED`, `FAILED` hoặc `CANCELLED`; chỉ `DRAFT` được sửa dòng và phiên `CANCELLED` không được đóng lại.

#### FR-17: Đóng Phiên nhập kho idempotent

Bác sĩ có thể xem lại và đóng Phiên nhập kho; hệ thống ghi toàn bộ Bút toán kho nhập đúng một lần.

**Hệ quả kiểm thử được:**
- Đóng thành công làm tăng đúng tổng số lượng từng thuốc/lô/vị trí.
- Retry cùng Phiên nhập kho trả lại kết quả đã có, không tạo Bút toán kho trùng.
- Một dòng không hợp lệ khiến toàn bộ thao tác đóng thất bại mà không thay đổi tồn.
- Phiên rỗng không được đóng; sau `CLOSED`, không thể thêm/sửa/xóa dòng.
- Hai lệnh đóng đồng thời chỉ có một lệnh được commit; lệnh còn lại nhận lại kết quả đã commit.

#### FR-18: Xem tồn hiện tại và thẻ kho

Bác sĩ có thể xem Số dư tồn theo thuốc, lô, hạn dùng và Vị trí; lọc và truy ngược thành thẻ Bút toán kho.

**Hệ quả kiểm thử được:**
- Tổng trên báo cáo bằng tổng Bút toán kho hợp lệ tại cùng thời điểm.
- Không cho phép chỉnh Số dư tồn trực tiếp từ giao diện hoặc API nghiệp vụ.

#### FR-19: Kiểm kê và điều chỉnh chênh lệch

Bác sĩ có thể ghi số lượng thực tế cho một đợt kiểm kê tại một thời điểm chốt Bút toán kho xác định, xem chênh lệch và xác nhận tạo Bút toán kho điều chỉnh có lý do.

**Hệ quả kiểm thử được:**
- Kiểm kê nháp không thay đổi tồn.
- Xác nhận chỉ ghi phần chênh lệch và không thể làm Số dư tồn âm.
- Retry xác nhận không tạo điều chỉnh trùng.
- Giao dịch phát sinh sau thời điểm chốt phải được áp dụng lại khi tính số dư cuối; nếu không xác định được chuỗi nguồn gốc, hệ thống yêu cầu đếm lại thay vì tự điều chỉnh.

#### FR-20: Chuyển, hỏng, hết hạn và trả nhà cung cấp

Bác sĩ có thể ghi nhận chuyển Vị trí, hủy do hỏng/hết hạn và trả nhà cung cấp bằng các nghiệp vụ có lý do.

**Hệ quả kiểm thử được:**
- Chuyển Vị trí ghi giảm và tăng trong cùng một thao tác nguyên tử, tổng toàn kho không đổi.
- Hủy/trả chỉ thành công khi đủ tồn ở lô/vị trí nguồn.
- Mỗi nghiệp vụ tạo các Bút toán kho có tham chiếu chung để đối soát.
- Sửa sai một nghiệp vụ đã post phải reverse đầy đủ các vế của lệnh gốc rồi post lệnh đúng; không reverse riêng một dòng làm mất cân bằng.

#### FR-21: Bảo vệ bất biến tồn kho

Mọi nghiệp vụ kho phải kiểm tra đủ tồn và cập nhật Bút toán kho cùng Số dư tồn như một đơn vị nguyên tử.

**Hệ quả kiểm thử được:**
- Không nghiệp vụ nào có thể tạo Số dư tồn âm.
- Hai thao tác đồng thời không được cùng tiêu thụ một lượng tồn.
- Lỗi giữa chừng không để lại Bút toán kho hoặc Số dư tồn đơn lẻ.

### 5.6 Toa thuốc, phát thuốc và điều chỉnh sau phát

#### FR-22: Lập Toa thuốc nháp

Bác sĩ có thể thêm thuốc, liều dùng, hướng dẫn, số lượng theo quy cách và giá vào Toa thuốc của Lượt khám nháp.

**Hệ quả kiểm thử được:**
- Số lượng được quy đổi rõ sang đơn vị cơ sở trước khi chốt.
- Giá và hệ số quy đổi được snapshot khi Chốt lượt khám.
- Toa thuốc nháp không làm giữ hoặc trừ tồn.

#### FR-23: Xác nhận Toa thuốc khi Chốt lượt khám

Khi Chốt lượt khám, hệ thống khóa phiên bản Toa thuốc và đưa toa sang trạng thái chờ phát.

**Hệ quả kiểm thử được:**
- Toa không hợp lệ làm thao tác chốt thất bại toàn bộ.
- Toa chờ phát hiển thị rõ là chưa trừ tồn.

#### FR-24: Đề xuất FEFO

Hệ thống đề xuất phân bổ thuốc từ các Lô thuốc còn hạn theo FEFO, có thể chia qua nhiều lô và Vị trí để đủ số lượng.

**Hệ quả kiểm thử được:**
- Lô hết hạn hoặc không đủ điều kiện không xuất hiện trong đề xuất.
- Nếu hai lô cùng hạn dùng, quy tắc phụ ổn định ưu tiên lô nhập trước.
- Nếu tổng tồn không đủ, hệ thống nêu rõ số thiếu và không cho xác nhận phát toàn phần.
- Khi xác nhận, backend đọc lại và tính lại thứ tự `(hạn dùng, thời điểm nhập đầu tiên, mã lô, mã vị trí)`; nếu khác preview, người dùng phải xem và xác nhận phân bổ mới.

#### FR-25: Xác nhận Phát thuốc thủ công

Bác sĩ xem phân bổ FEFO và xác nhận Phát thuốc; hệ thống tạo Bút toán kho xuất đúng một lần.

**Hệ quả kiểm thử được:**
- Phát thuốc thành công trừ đúng từng lô/vị trí và chuyển Toa thuốc sang đã phát.
- Retry cùng lệnh không xuất hai lần.
- V1 không tự động phát thuốc chỉ vì Toa thuốc được tạo hoặc chốt.

#### FR-26: Ghi nhận ngoại lệ FEFO

Bác sĩ có thể đổi lô đề xuất khi có lý do và lô thay thế hợp lệ, đủ tồn.

**Hệ quả kiểm thử được:**
- Hệ thống yêu cầu lý do khi không chọn lô FEFO đầu tiên.
- Ngoại lệ được ghi vào Nhật ký thao tác quan trọng.

#### FR-27: Điều chỉnh Toa thuốc đã chốt nhưng chưa phát

Bác sĩ có thể tạo Phiên bản toa thuốc mới trước khi phát; phiên bản mới thay thế toa chờ phát và chênh lệch doanh thu được ghi khi xác nhận phiên bản vì chưa có nghĩa vụ thuốc đã thực hiện.

**Hệ quả kiểm thử được:**
- Phiên bản cũ vẫn xem được.
- Chỉ phần chênh lệch được cộng/trừ vào Doanh thu ghi nhận.
- Phiên bản mới trở thành toa chờ phát duy nhất.

#### FR-28: Điều chỉnh Toa thuốc đã phát

Bác sĩ có thể tạo Phiên bản toa thuốc mới, xem phần thuốc/tiền tăng giảm và xác nhận tạo Hồ sơ điều chỉnh. Mỗi dòng Toa thuốc có định danh nguồn gốc ổn định; phần chênh lệch kho được tính theo thuốc và số lượng đơn vị cơ sở. Đổi thuốc được hiểu là bỏ dòng cũ và thêm dòng mới. Phần tăng trở thành nghĩa vụ phát thêm; phần giảm trở thành nghĩa vụ nhận hoàn.

**Hệ quả kiểm thử được:**
- Không sửa hoặc xóa Bút toán kho của lần phát trước.
- Phát thêm tuân thủ FEFO và đủ tồn như FR-24–FR-25; chỉ phần đã phát thêm mới tăng Doanh thu ghi nhận.
- Giảm thuốc chỉ giảm Doanh thu ghi nhận theo phần Bác sĩ đã nhận lại và chấp nhận hoàn; chỉ thuốc đủ điều kiện mới tăng tồn bán được.
- Hồ sơ điều chỉnh có trạng thái `PENDING`, `PARTIALLY_COMPLETED`, `COMPLETED` hoặc `CANCELLED`; không cho mở hồ sơ mới khi còn hồ sơ chưa kết thúc.
- Mỗi Lần thực hiện thuốc có trạng thái quan sát được `PENDING`, `PROCESSING`, `FAILED_RETRYABLE`, `FAILED_MANUAL`, `COMPLETED` hoặc `CANCELLED`; trạng thái lỗi không được làm thay đổi tồn hoặc doanh thu.

#### FR-29: Hoàn thuốc sau phát

Bác sĩ có thể xác nhận số lượng thực nhận lại, lô/vị trí nhận lại và tình trạng thuốc; thuốc không đủ điều kiện nhập lại được ghi nhận hủy thay vì tăng tồn khả dụng.

**Hệ quả kiểm thử được:**
- Không thể hoàn nhiều hơn số đã phát trừ số đã hoàn trước đó.
- Hoàn đủ điều kiện tạo Bút toán kho tăng. Thuốc thực nhận nhưng không đủ điều kiện bán được ghi vào khu vực không khả dụng rồi hủy bằng cặp nghiệp vụ có liên kết; không trừ lần hai từ tồn bán được.
- Mỗi lần hoàn tham chiếu Toa thuốc, phiên bản và lần phát gốc.
- Hoàn một phần cập nhật nghĩa vụ còn lại; hủy phần còn lại cần lý do và không tạo giảm doanh thu cho số chưa nhận.

### 5.7 Doanh thu, dashboard, cảnh báo và báo cáo

#### FR-30: Tính và snapshot giá trị Lượt khám

Hệ thống tính tiền dịch vụ và thuốc từ phiên bản được chốt, lưu đơn giá, số lượng, giảm giá và tổng tiền tại thời điểm đó. Điều chỉnh dịch vụ ghi delta khi được xác nhận; điều chỉnh thuốc sau phát ghi delta theo từng Lần thực hiện thuốc hoàn tất.

**Hệ quả kiểm thử được:**
- Thay đổi giá Danh mục thuốc sau này không làm đổi lịch sử.
- Tổng tiền bằng tổng chi tiết hợp lệ sau giảm giá và điều chỉnh.
- Mọi delta doanh thu có `service_date`, `posted_at`, nguồn phiên bản và ngày báo cáo là ngày `posted_at`; báo cáo lịch sử không âm thầm restate ngày cũ.

#### FR-31: Sổ Doanh thu ghi nhận

Bác sĩ có thể xem doanh thu theo ngày, khoảng ngày và loại khoản thu; mỗi dòng truy được về Lượt khám hoặc điều chỉnh.

**Hệ quả kiểm thử được:**
- Lượt khám nháp/hủy không được tính như doanh thu dương.
- Điều chỉnh và hoàn tiền hiển thị riêng, tổng ròng khớp các phiên bản đã chốt.

#### FR-32: Dashboard vận hành

Bác sĩ xem được số lượt khám, doanh thu ròng, toa chờ phát, Phiên nhập kho nháp, thuốc tồn thấp, thuốc sắp hết hạn và các lịch tái khám cần nhắc.

**Hệ quả kiểm thử được:**
- Số liệu có mốc thời gian cập nhật và liên kết tới danh sách chi tiết.
- Dashboard không tính giao dịch nháp vào số đã hoàn tất.
- Lịch tái khám xuất hiện trong danh sách nhắc đúng ngày `revisit_date - 2 ngày`; quá ngày tái khám được tách thành trạng thái quá hạn.

#### FR-33: Cảnh báo hạn dùng và tồn thấp

Hệ thống tính `days_until_expiry = expiry_date - current_date`, hiển thị số ngày chênh lệch, đồng thời liệt kê/cảnh báo Lô thuốc còn không quá 90, 60 và 30 ngày đến hạn, lô đã hết hạn và thuốc dưới ngưỡng tồn.

**Hệ quả kiểm thử được:**
- Một lô được xếp vào mức cảnh báo nghiêm trọng nhất áp dụng, không lặp thành nhiều dòng.
- Lô hết tồn không tạo cảnh báo hạn dùng.
- Người dùng có thể đánh dấu đã xem; cảnh báo xuất hiện lại khi chuyển sang ngưỡng nghiêm trọng hơn.

#### FR-34: Xuất báo cáo

Bác sĩ có thể lọc, in hoặc xuất dữ liệu doanh thu và lịch sử điều chỉnh lâm sàng/tài chính.

**Hệ quả kiểm thử được:**
- File xuất ghi rõ điều kiện lọc và thời điểm tạo.
- Tổng trên file xuất khớp màn hình cùng điều kiện lọc.

#### FR-35: Dashboard và xuất báo cáo tồn kho

Bác sĩ có thể xem và xuất tồn hiện tại, thẻ kho, lô sắp hết hạn, thuốc dưới ngưỡng và các giao dịch kho theo bộ lọc.

**Hệ quả kiểm thử được:**
- Tổng tồn theo thuốc bằng tổng chi tiết theo lô/vị trí và truy ngược được về Bút toán kho.
- File xuất ghi rõ điều kiện lọc, thời điểm tạo và khớp màn hình cùng điều kiện.
- Quét mã vị trí dạng `LOC:<id>` mở đúng Vị trí đang hoạt động; vị trí không hợp lệ không được tự chọn.

### 5.8 Migration và thay thế AppSheet

#### FR-36: Nhập dữ liệu từ AppSheet/Google Sheets

Hệ thống có thể nhập đủ năm bảng nguồn (`PATIENTS`, `TRANSACTIONS`, `MEDICINE_TRANS`, `MEDICINES`, `CONFIG`), tài sản Google Drive/PDF được chọn và số dư đầu kỳ theo manifest/mapping được duyệt. Số dư đầu kỳ phải tạo batch Bút toán kho `OPENING_BALANCE`, không ghi thẳng Số dư tồn.

**Hệ quả kiểm thử được:**
- Mỗi bản ghi nguồn có kết quả nhập: thành công, bỏ qua có lý do hoặc lỗi cần xử lý.
- Chạy lại cùng gói dữ liệu không tạo bản ghi trùng.
- Dữ liệu lịch sử giữ mã nguồn để đối soát.
- Mỗi tài sản có owner record/version, MIME type, kích thước, checksum và trạng thái migration; mẫu kiểm tra phải mở được sau khi thu hồi quyền nguồn cũ.
- Mỗi bảng/công thức/capability nguồn được phân loại `migrate`, `recompute`, `replace` hoặc `retire-with-approval`; bảng `CONFIG` không được bỏ qua ngầm.

#### FR-37: Đối soát trước Cutover

Hệ thống tạo báo cáo so sánh số lượng bản ghi, tổng doanh thu lịch sử trong phạm vi chuyển và tồn đầu kỳ giữa nguồn và Web.

**Hệ quả kiểm thử được:**
- Sai lệch mã bản ghi cốt lõi, Doanh thu ghi nhận trong phạm vi chuyển và `OPENING_BALANCE` phải bằng 0; nội dung phi cấu trúc được kiểm theo sampling plan có chủ phòng khám ký duyệt.
- Mọi dòng lỗi phải được sửa, nhập lại hoặc có quyết định loại trừ cụ thể; không được miễn trừ chung cho bất biến kho, tài chính, bảo mật và khả năng phục hồi.

#### FR-38: Thực hiện Cutover có kiểm soát

Chủ phòng khám có thể thực hiện runbook: dừng mọi đường ghi AppSheet/Google Sheets → tắt và chờ Bot hoàn tất → ghi revision/record count ban đầu → full export đủ năm bảng và asset manifest theo một `cutover_id` → lặp export kiểm chứng checksum/record count không đổi → import manifest cuối → đối soát → xác nhận backup → mở quyền ghi Web.

**Hệ quả kiểm thử được:**
- Thời điểm Cutover và người xác nhận được ghi Nhật ký thao tác quan trọng.
- Sau Cutover, hướng dẫn vận hành không yêu cầu ghi thêm vào AppSheet.
- Nếu hai lần export sau khi freeze không cho cùng checksum/record count hoặc revision nguồn tiếp tục thay đổi, Cutover phải bị hủy để tìm đường ghi chưa khóa.
- Trước Điểm không thể quay lại, Cutover có thể hủy và mở lại AppSheet. Sau lần ghi production đầu tiên trên Web, chỉ cho phép restore/forward-fix trên Web; không quay lại AppSheet nếu chưa có reverse migration đã được kiểm chứng.

#### FR-39: Lưu trữ AppSheet ở chế độ tham chiếu

Sau Cutover, dữ liệu AppSheet được giữ chỉ đọc trong thời gian lưu trữ đã thống nhất để tra cứu khi cần.

**Hệ quả kiểm thử được:**
- Người vận hành không thể vô tình tiếp tục quy trình ghi dữ liệu vào AppSheet.
- Tài liệu Cutover chỉ rõ ngày Web bắt đầu là nguồn sự thật.

#### FR-40: Baseline thay thế AppSheet

Trước Cutover, hệ thống phải có ma trận toàn bộ bảng, trường/công thức quan trọng, View, Action, Bot, báo cáo và tài sản AppSheet/Google Drive đang dùng; mỗi mục được ánh xạ sang FR, lưu trữ chỉ đọc hoặc loại bỏ có phê duyệt.

**Hệ quả kiểm thử được:**
- Không còn capability nguồn ở trạng thái chưa phân loại.
- Các luồng được giữ lại có bằng chứng UAT trên Web; mục loại bỏ có chủ phòng khám phê duyệt.
- Kế hoạch tồn kho AppSheet cũ không được dùng như implementation plan Web khi mâu thuẫn với PRD này.
- Artifact nghiệm thu là [appsheet-parity-matrix.md](appsheet-parity-matrix.md) ở trạng thái `approved`.

## 6. Yêu cầu phi chức năng

### Hiệu năng và khả dụng

- **NFR-1:** Với dữ liệu tối thiểu 10.000 Lượt khám, 100 thuốc và 100.000 Bút toán kho trên mạng băng rộng thông thường, 95% lượt tải trang nghiệp vụ hoàn tất trong 2 giây và 95% thao tác ghi thông thường phản hồi trong 3 giây, không tính thời gian tải tệp lớn.
- **NFR-2:** Giao diện responsive từ viewport rộng 360 px đến desktop. Điện thoại hỗ trợ tra cứu, dashboard và đính kèm ảnh; tablet/desktop hỗ trợ đầy đủ nghiệp vụ. Luồng máy quét barcode kiểu bàn phím không yêu cầu chuột giữa các lần quét liên tiếp.
- **NFR-3:** Các luồng chính có thể thao tác bằng bàn phím, có nhãn trường rõ và thông báo lỗi chỉ ra cách sửa.

### Toàn vẹn dữ liệu

- **NFR-4:** Mọi thao tác làm thay đổi tồn hoặc doanh thu là nguyên tử và idempotent tại ranh giới lệnh nghiệp vụ. Cùng khóa/cùng payload trả kết quả gốc; cùng khóa/khác payload bị từ chối; retry đồng thời chỉ có một commit. Khóa được giữ ít nhất 90 ngày, riêng import/cutover được giữ vĩnh viễn cùng manifest.
- **NFR-5:** Không cho phép tồn âm; mọi Bút toán kho và điều chỉnh tài chính đã xác nhận là append-only hoặc versioned.
- **NFR-6:** Thời gian hệ thống và dữ liệu báo cáo dùng múi giờ `Asia/Ho_Chi_Minh`; số tiền dùng VND và quy tắc làm tròn thống nhất.
- **NFR-7:** Bút toán kho là lịch sử nguồn; Số dư tồn chỉ là bản chiếu có thể đối soát/tái tạo. Không lưu cột tham chiếu ngược, quan hệ ngược hoặc giá trị suy ra như tháng/năm/số ngày đến hạn làm nguồn nghiệp vụ có thể sửa. Dữ liệu lịch sử bất biến dùng thực thể phiên bản hoặc bản chụp có chủ đích.

### Bảo mật và riêng tư

- **NFR-8:** Toàn bộ truy cập production dùng kết nối mã hóa; bí mật và mật khẩu không xuất hiện trong source code hoặc log.
- **NFR-9:** Dữ liệu bệnh nhân, tệp y khoa và PDF chỉ được truy cập trong phiên đã xác thực; URL tệp không được công khai vĩnh viễn.
- **NFR-10:** Log kỹ thuật không ghi toàn bộ nội dung chẩn đoán, số điện thoại hoặc dữ liệu nhạy cảm nếu không cần thiết để xử lý lỗi.
- **NFR-11:** Phiên đăng nhập tự khóa sau tối đa 30 phút không hoạt động; sự kiện đăng nhập thất bại, đổi mật khẩu, xem/tải tài liệu và thao tác đặc quyền được audit tối thiểu 12 tháng.

### Sao lưu và phục hồi

- **NFR-12:** Production được backup tự động ít nhất mỗi ngày, lưu tối thiểu 30 ngày; trước Cutover phải có một lần diễn tập restore thành công.
- **NFR-13:** Mục tiêu mất dữ liệu tối đa (RPO) là 24 giờ và thời gian phục hồi mục tiêu (RTO) là 4 giờ cho V1.
- **NFR-14:** Lỗi backup, migration hoặc tác vụ định kỳ phải được phát hiện và thông báo trên dashboard vận hành trong tối đa 4 giờ.

### Khả năng kiểm thử và vận hành

- **NFR-15:** Các quy tắc chốt, phát thuốc, FEFO, điều chỉnh, idempotency, không tồn âm và migration có kiểm thử tự động trên cơ sở dữ liệu tương đương production.
- **NFR-16:** Môi trường thử nghiệm không được phép kết nối hoặc reset cơ sở dữ liệu development/production.
- **NFR-17:** Mọi release production có migration dữ liệu phải có backup, checklist xác minh và đường lui được ghi lại.

## 7. Phạm vi phát hành

Các release tích lũy: mỗi release phải hồi quy toàn bộ FR/NFR đã đạt ở release trước. Cột “Phạm vi FR” chỉ liệt kê capability tăng thêm.

| Release | Môi trường/quyền ghi | Phạm vi FR tăng thêm | NFR và gate hoàn thành |
|---|---|---|---|
| **A — Inventory foundation/pilot** | Development/test và bản sao production chỉ đọc; không ghi dữ liệu production | FR-1–FR-2, FR-11–FR-21, FR-33, FR-35 | NFR-1–NFR-12 và NFR-15–NFR-16 áp dụng; danh mục/đơn vị/barcode/vị trí/lô, nhập kho, kiểm kê, chuyển/hủy/trả, cảnh báo và báo cáo tồn đạt acceptance; authentication tối thiểu và backup môi trường pilot hoạt động. |
| **B — Clinic daily workflow** | Staging gần production, dữ liệu rehearsal; AppSheet vẫn là nguồn production | FR-3–FR-10, FR-22–FR-32, FR-34 | Hồi quy Release A; UJ-1–UJ-5, mẫu lâm sàng/PDF đã duyệt, Toa thuốc → xác nhận phát và Hồ sơ điều chỉnh đang chờ/hoàn thành một phần/hoàn tất đạt UAT; không có Bot AppSheet/Web cùng ghi ledger. |
| **C — Production migration and Cutover** | Production; chỉ mở ghi Web tại Điểm không thể quay lại | FR-36–FR-40 | Hồi quy A/B và đạt toàn bộ NFR-1–NFR-17; ma trận tương đương không còn mục chưa phân loại; import/asset migration và đối soát sai lệch bằng 0 đạt; restore drill, năm ngày diễn tập, runbook freeze/full export kiểm chứng/Cutover và UAT được ký duyệt. |

## 8. Ngoài phạm vi V1

- Multi-tenant, nhiều phòng khám hoặc nhiều kho độc lập.
- Phân quyền nhiều vai trò phức tạp; V1 vẫn lưu actor để mở rộng sau này.
- Cổng bệnh nhân, đặt lịch online, nhắc lịch SMS/Zalo/email.
- Thanh toán online, bảo hiểm, hóa đơn điện tử và tích hợp kế toán.
- Tự động phát thuốc ngay khi chốt Toa thuốc.
- AI hỗ trợ chẩn đoán hoặc diễn giải ảnh siêu âm.
- Ứng dụng mobile native và vận hành offline hoàn toàn.

## 9. Tiêu chí thành công

### Chỉ số chính

- **SM-1:** Trong 30 ngày đầu sau Cutover, 100% Lượt khám mới được hoàn tất trên Web và không có bản ghi vận hành mới trên AppSheet. Nguồn đo: audit Web và log thay đổi nguồn cũ; owner: chủ phòng khám. Xác nhận FR-3–FR-10 và FR-38–FR-40.
- **SM-2:** Kiểm kê 100% thuốc/lô/vị trí tại cuối rehearsal và cuối tuần đầu production khớp Số dư tồn sau khi mọi chênh lệch có lý do được xử lý. Nguồn đo: biên bản kiểm kê; owner: chủ phòng khám. Xác nhận FR-17–FR-21 và FR-25–FR-29.
- **SM-3:** Trong 30 ngày đầu, doanh thu từng ngày khớp 100% tổng posting có `posted_at` trong ngày, bao gồm delta điều chỉnh. Nguồn đo: sổ doanh thu và chi tiết Lượt khám; owner: chủ phòng khám. Xác nhận FR-8–FR-9 và FR-30–FR-31.

### Chỉ số phụ

- **SM-4:** Trong UAT gồm tối thiểu 10 Lượt khám đại diện, trung vị thời gian thao tác hệ thống từ mở hồ sơ đến PDF `READY` không quá 10 phút; thời gian trao đổi chuyên môn được bấm tạm dừng. Xác nhận FR-3–FR-10 và FR-22–FR-25.
- **SM-5:** Không có lần phát thuốc trùng do retry và không có Số dư tồn âm trong pilot/cutover. Xác nhận FR-17, FR-21 và FR-25.
- **SM-6:** 100% Lô thuốc còn tồn và đến hạn trong 90 ngày xuất hiện đúng trong cảnh báo. Xác nhận FR-15 và FR-33.

### Counter-metrics

- **SM-C1:** Không tối ưu tốc độ nhập bằng cách bỏ bước xác nhận đối với chốt, phát, hoàn, kiểm kê hoặc điều chỉnh.
- **SM-C2:** Không đạt mục tiêu “thay AppSheet nhanh” bằng ghi kép kéo dài hoặc bỏ qua đối soát/restore trước Cutover.

## 10. Rủi ro và biện pháp giảm thiểu

- **Sai lệch nguồn sự thật:** Quy định ngày Cutover rõ ràng; trước ngày đó dữ liệu production hiện hữu vẫn thuộc AppSheet, sau ngày đó chỉ Web được ghi.
- **Xuất kho hai lần:** Phát thuốc là lệnh xác nhận riêng, có khóa idempotency; không có bot tự xuất khi tạo Toa thuốc.
- **Sửa lịch sử làm sai tồn/doanh thu:** Dùng phiên bản và bút toán chênh lệch; cấm sửa/xóa bản đã xác nhận.
- **Quy đổi đơn vị sai:** Một đơn vị cơ sở, hệ số có hiệu lực theo thời gian và snapshot vào giao dịch.
- **FEFO không đủ cho nhiều lô:** Phân bổ ở backend như một giao dịch, không chỉ là gợi ý giao diện.
- **Mất dữ liệu khi bỏ AppSheet:** Backup, restore drill, watermark, nhập delta cuối và đối soát là release gate; sau Điểm không thể quay lại dùng restore/forward-fix thay vì quay lại ghi AppSheet.
- **Dữ liệu sức khỏe bị lộ:** Xác thực, quyền truy cập tệp, kết nối mã hóa và log tối thiểu dữ liệu nhạy cảm.

## 11. Điều kiện nghiệm thu Cutover

Cutover chỉ được phép khi tất cả điều kiện sau đạt:

1. FR-1–FR-40 thuộc phạm vi V1 đã được nghiệm thu. Không được miễn trừ các yêu cầu về tồn không âm, lịch sử bất biến/có phiên bản, chống ghi trùng, sai lệch bằng 0 cho mã cốt lõi/tồn/doanh thu, xác thực, backup/restore và quyền truy cập dữ liệu.
   Yêu cầu khác chỉ được miễn trừ bằng biên bản có phạm vi, thời hạn, biện pháp giảm thiểu và chữ ký chủ phòng khám; waiver hết hạn trước Cutover nếu chưa được gia hạn rõ ràng.
2. Luồng UJ-1–UJ-5 chạy thành công với dữ liệu thử đại diện.
3. Danh mục thuốc, đơn vị, barcode, Vị trí và Lô thuốc đã được làm sạch.
4. Mã bản ghi cốt lõi, `OPENING_BALANCE` và doanh thu lịch sử trong phạm vi migration có sai lệch bằng 0; content/asset sampling đạt ngưỡng trong [migration-inventory.md](migration-inventory.md).
5. Backup production và restore drill thành công.
6. Người dùng hoàn tất ít nhất năm ngày chạy thử trên môi trường gần production mà không có lỗi P0/P1 chưa xử lý.
7. Runbook có `cutover_id`, revision/record count/checksum từng nguồn, hai full export sau freeze cho kết quả không đổi, bằng chứng tắt mọi đường ghi/Bot AppSheet, hỗ trợ ngày Cutover và Điểm không thể quay lại rõ ràng.
8. AppSheet được chuyển chỉ đọc/lưu trữ sau xác nhận cuối.
9. Ma trận parity FR-40 không còn mục chưa phân loại; mọi mục loại bỏ có phê duyệt.

## 12. Hạng mục mở và cổng phát hành

1. **Cổng UX Release B:** Product/BA hoàn tất [clinical-template-baseline.md](clinical-template-baseline.md); chủ phòng khám ký duyệt danh sách mẫu khám/siêu âm hiện dùng, trường bắt buộc, bố cục PDF và bộ file chuẩn trước khi chốt UX Clinic Core.
2. **Cổng Migration Release C:** [migration-inventory.md](migration-inventory.md) được điền từ source export và ký duyệt. Tất cả dữ liệu cấu trúc của năm bảng nguồn được nhập; mọi ảnh/PDF có tham chiếu từ Lượt khám được copy hoặc đưa vào archive truy cập được từ Web. File mồ côi được giữ trong manifest archive để tra cứu.
3. **Quyết định V1:** Không tự động xóa tệp y khoa/PDF. Kiến trúc phải hỗ trợ retention cấu hình được; chủ phòng khám xác lập chính sách pháp lý/vận hành trước production hardening.
4. **Post-V1:** Cảnh báo chỉ hiển thị trong Web ở V1; email/Zalo được xem lại sau 30 ngày vận hành, không chặn Cutover.

## 13. Chỉ mục giả định

- Giả định tại FR-5: tối đa 10 tệp/ảnh trên một Lượt khám, tối đa 15 MB mỗi tệp. Owner: Product/BA; xác nhận lại trước khi triển khai story upload ảnh/tệp và trước UAT Release B.
