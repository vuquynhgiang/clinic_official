# Addendum kỹ thuật và quyết định downstream — TH Clinic Web

Tài liệu này giữ những chi tiết có ích cho kiến trúc và lập kế hoạch triển khai nhưng không thuộc yêu cầu sản phẩm chính.

## Hiện trạng đã có

- Repository đã có nền tảng Next.js/Prisma/PostgreSQL cho `INV-001 Inventory Ledger` ở môi trường development.
- Slice hiện tại đã có Bút toán kho append-only, cập nhật số dư nguyên tử, chống tồn âm và idempotency cho lệnh ghi ledger.
- Đây chưa phải capability tồn kho hoàn chỉnh: chưa có UI production, receiving, FEFO, liên kết Toa thuốc, migration hoặc authentication production đầy đủ.

## Guardrail bắt buộc

- Trước Cutover, AppSheet/Google Sheets hiện hữu vẫn là nguồn production; không sửa cấu trúc năm bảng gốc khi chưa qua giai đoạn chuẩn bị/migration được duyệt.
- Không có đường ghi trực tiếp vào `STOCK_BY_LOCATION`; mọi biến động phải đi qua `INVENTORY_LEDGER`.
- `INVENTORY_LEDGER` là append-only; sửa sai dùng Bút toán kho bù trừ.
- Đóng Phiên nhập kho, Phát thuốc, hoàn thuốc, kiểm kê và migration phải idempotent.
- Chọn lô FEFO và kiểm tra đủ tồn phải xảy ra trong backend transaction.
- Phát thuốc từ Toa thuốc cần xác nhận thủ công trong V1; không kích hoạt bot tự động.
- Kế hoạch tồn kho AppSheet P0–P6 là tài liệu legacy để lấy yêu cầu và test case; không xây mới `Bot_CapNhatTon`, `Bot_DongPhien` hoặc `Bot_XuatKho` trên production.
- Không lưu cột dereference/virtual column làm dữ liệu vận hành; lịch sử bất biến dùng entity phiên bản hoặc artifact snapshot rõ mục đích.

## State model bắt buộc cho downstream

State không được gộp giữa nội dung lâm sàng, Toa thuốc và việc thực hiện phát/hoàn. Mỗi aggregate có vòng đời riêng.

### Phiên bản lượt khám

| State | Ý nghĩa | Transition hợp lệ |
|---|---|---|
| `DRAFT` | Sửa tự do, chưa ghi doanh thu/tồn | `CONFIRMED`, `CANCELLED` |
| `CONFIRMED` | Bất biến; snapshot lâm sàng, patient revision, mẫu và giá | `SUPERSEDED`, `VOIDED` |
| `SUPERSEDED` | Có phiên bản mới thay thế hiệu lực; vẫn xem/in được | Terminal |
| `VOIDED` | Hồ sơ bị vô hiệu hóa có lý do; không tự động reverse tiền hoặc thuốc | Terminal |
| `CANCELLED` | Nháp bị bỏ | Terminal |

### Phiên bản toa thuốc

| State | Ý nghĩa | Transition hợp lệ |
|---|---|---|
| `DRAFT` | Sửa dòng toa; không giữ/trừ tồn | `AWAITING_DISPENSE`, `CANCELLED` |
| `AWAITING_DISPENSE` | Đã chốt doanh thu, chờ xác nhận phát | `DISPENSED`, `SUPERSEDED` |
| `DISPENSED` | Lần phát ban đầu hoàn tất | `SUPERSEDED` |
| `SUPERSEDED` | Phiên bản mới thay thế; nghĩa vụ cũ được theo dõi trong Hồ sơ điều chỉnh | Terminal |
| `CANCELLED` | Toa nháp bị bỏ | Terminal |

### Hồ sơ điều chỉnh và nghĩa vụ thực hiện

| State | Ý nghĩa | Transition hợp lệ |
|---|---|---|
| `PENDING` | Đã duyệt; chưa hoàn tất nghĩa vụ nào | `PARTIALLY_COMPLETED`, `COMPLETED`, `CANCELLED` |
| `PARTIALLY_COMPLETED` | Đã phát thêm/nhận hoàn một phần | `PARTIALLY_COMPLETED`, `COMPLETED`, `CANCELLED` |
| `COMPLETED` | Mọi nghĩa vụ đã xử lý hoặc phần còn lại đã được hủy có lý do | Terminal |
| `CANCELLED` | Không tiếp tục; phần chưa thực hiện không tác động kho/doanh thu | Terminal |

- Mỗi Toa thuốc chỉ có một Hồ sơ điều chỉnh mở.
- Mỗi nghĩa vụ `ADDITIONAL_DISPENSE`/`RETURN` có số yêu cầu, số hoàn tất và số còn lại theo đơn vị cơ sở.
- Phát thêm chỉ ghi tăng doanh thu và giảm tồn theo phần thực phát.
- Nhận hoàn chỉ ghi giảm doanh thu theo phần được chấp nhận hoàn. Thuốc bán lại được tăng tồn khả dụng; thuốc không bán lại được nhận vào tồn không khả dụng rồi hủy, tránh giảm tồn hai lần.
- Chỉ đổi liều/hướng dẫn không tạo nghĩa vụ tiền hoặc kho.

### Lần thực hiện thuốc

| State | Ý nghĩa | Side effect |
|---|---|---|
| `PENDING` | Chưa bắt đầu phát thêm/nhận hoàn | Không |
| `PROCESSING` | Command đang được xử lý; duplicate command chờ/đọc kết quả | Chưa công bố kết quả |
| `FAILED_RETRYABLE` | Lỗi tạm thời, có thể retry cùng idempotency key | Không |
| `FAILED_MANUAL` | Lỗi không tự retry; cần người vận hành xử lý/hủy | Không |
| `COMPLETED` | Số lượng thực hiện đã commit nguyên tử với ledger và posting doanh thu | Tồn/doanh thu theo lượng thực hiện |
| `CANCELLED` | Không tiếp tục thực hiện | Không |

Hồ sơ điều chỉnh chuyển `PARTIALLY_COMPLETED` hoặc `COMPLETED` từ tổng các Lần thực hiện thuốc `COMPLETED`, không từ các attempt lỗi. Retry không tạo thêm lần thực hiện nghiệp vụ nếu command gốc đã commit.

## Hợp đồng idempotency dùng chung

- Scope khóa tối thiểu: loại command + aggregate/source manifest + khóa do client cấp.
- Cùng khóa và cùng fingerprint payload trả đúng kết quả/ID đã commit.
- Cùng khóa nhưng payload khác trả lỗi conflict và không ghi dữ liệu.
- Hai lệnh đồng thời cùng khóa chỉ một lệnh commit; lệnh còn lại chờ/đọc kết quả đó.
- Timeout sau commit có thể retry an toàn.
- Khóa nghiệp vụ online giữ tối thiểu 90 ngày; khóa import/Cutover giữ cùng manifest không thời hạn.

## Hợp đồng PDF/tài sản

- Khi tạo phiếu khám mới, Web cung cấp thao tác `Tạo phiếu in`/`In phiếu khám`; không cần AppSheet Bot hoặc background trigger để khởi tạo phiếu.
- Form in lấy dữ liệu của Phiên bản lượt khám và fill vào template Google Docs hiện tại; bản Web có thể render preview trước khi người dùng in hoặc xuất PDF.
- Template baseline hiện đã xác nhận các placeholder: `Revisit`, `Name`, `Gender`, `Address`, `DayofBirth`, `Diagnosis`, `Phone`, `Description`, `Picture`, `Conclusion`, `Date`, `Signature`.
- Artifact gắn với Phiên bản lượt khám và có state `PENDING`, `READY`, `FAILED` nếu người dùng chọn xuất/lưu PDF; thao tác in trực tiếp có thể không cần lưu artifact.
- `READY` là file bất biến; chỉnh hồ sơ tạo artifact mới, không ghi đè file cũ.
- Object private; chỉ truy cập trong phiên đăng nhập hoặc signed URL ngắn hạn. Quy tắc public URL của kiến trúc cũ bị thay thế bởi quyết định này.
- Retry cùng phiên bản/template không tạo file trùng.
- Golden-file test xác nhận bố cục hai cột chữ–hình và các mẫu thực tế trước Release B.
- Patient master dùng cho tìm kiếm; Phiên bản lượt khám tham chiếu patient revision hoặc snapshot có chủ đích để in lại không đổi khi thông tin hiện tại thay đổi.

## Ranh giới release kỹ thuật

1. **Release A:** hoàn thiện domain inventory, catalog/unit/barcode/location/lot, receiving, count/correction, reporting và UI pilot.
2. **Release B:** patient/visit/ultrasound/prescription/revenue/PDF; tích hợp phát thuốc thủ công và adjustment workflow.
3. **Release C:** operations hardening, migration rehearsals, backup/restore, Cutover toàn hệ thống và decommission AppSheet write path. Authentication tối thiểu đã có từ Release A; Release C kiểm chứng production hardening.

## Dữ liệu migration cần mapping

- Mã nguồn → mã Web cho Bệnh nhân, Lượt khám, thuốc và các chi tiết liên quan.
- Disposition đủ năm bảng nguồn: `PATIENTS`, `TRANSACTIONS`, `MEDICINE_TRANS`, `MEDICINES`, `CONFIG`; mỗi field/formula là migrate, recompute, replace hoặc retire-with-approval.
- Chuẩn hóa tên thuốc trùng, đơn vị cơ sở, quy cách và barcode.
- Xử lý Lô thuốc thiếu số lô/hạn dùng và xác lập Số dư tồn đầu kỳ.
- Số dư đầu kỳ đi qua batch `OPENING_BALANCE` có cutover/manifest ID; re-import không cộng chồng.
- Snapshot giá/doanh thu lịch sử để thay đổi Danh mục thuốc không làm đổi quá khứ.
- Manifest cho mỗi lần import: nguồn, checksum, thời điểm, số bản ghi và kết quả từng dòng.
- Asset manifest cho ảnh/PDF: source ID/path, owner record/version, MIME, size, checksum và trạng thái.

## Runbook Cutover tối thiểu

1. Gán `cutover_id`, khóa UI/Action/API và quyền chỉnh trực tiếp Google Sheets; thông báo bắt đầu cửa sổ Cutover.
2. Tắt Bot, đợi job đang chạy kết thúc và ghi bằng chứng không còn write path.
3. Ghi source revision nếu có, record count và checksum; full export đủ năm bảng và asset manifest dưới cùng `cutover_id`.
4. Lặp full export sau freeze. Chỉ tiếp tục khi revision/record count/checksum không đổi; nếu khác, hủy Cutover để tìm đường ghi còn hoạt động.
5. Import manifest cuối, tạo `OPENING_BALANCE`, migrate asset và chạy đối soát. Không dựa riêng vào timestamp của từng dòng làm watermark xuyên bảng.
6. Nếu chưa mở quyền ghi Web và gate thất bại: hủy Cutover, mở lại AppSheet.
7. Nếu gate đạt: ký duyệt, mở quyền ghi Web và ghi Điểm không thể quay lại.
8. Sau mốc này: restore/forward-fix trên Web; không quay về AppSheet nếu chưa có reverse migration đã được diễn tập.

## Baseline parity khởi tạo

| Nguồn hiện có | Disposition đích | Bằng chứng cần có |
|---|---|---|
| `PATIENTS` và lịch sử liên quan | Migrate vào Bệnh nhân/Patient revision | Count, ID mapping, phone normalization, sample history |
| `TRANSACTIONS` | Migrate vào Lượt khám/Phiên bản lượt khám | Count, totals, mẫu nội dung và PDF |
| `MEDICINE_TRANS` | Migrate vào Phiên bản toa thuốc/chi tiết | Count, medicine mapping, qty/price snapshot |
| `MEDICINES` | Migrate/chuẩn hóa Danh mục thuốc | 100% thuốc có disposition, unit/barcode mapping |
| `CONFIG` | Recompute/replace/retire từng formula | Mapping `Date`, `Notification Count` và mọi config thực dùng |
| Google Drive ảnh/PDF | Copy hoặc archive truy cập từ Web | Asset manifest, checksum, mở mẫu sau khi revoke nguồn |
| AppSheet View/Action/Bot/report | Map sang FR hoặc retire-with-approval | Ma trận đầy đủ sau khi kiểm kê live app và UAT evidence |

## Quyết định được hoãn cho kiến trúc/UX

- Nhà cung cấp object storage và thời hạn signed URL cụ thể.
- Cơ chế session, provider xác thực và chính sách đổi/quên mật khẩu.
- Layout chi tiết của từng mẫu siêu âm/PDF sau khi baseline parity được chủ phòng khám duyệt.
- Schema vật lý cho state, phiên bản, command và idempotency key trong database.
- Cơ chế cảnh báo trong ứng dụng và scheduler; riêng lịch tái khám đã chốt công thức nhắc trước 2 ngày.

## Quy tắc ngày hạn và lịch tái khám

- Hạn thuốc: `days_until_expiry = expiry_date - current_date`. Web hiển thị số ngày chênh lệch và phân loại tối thiểu: đã hết hạn (`< 0`), hết hạn hôm nay (`= 0`), còn hạn (`> 0`); các mức cảnh báo sớm hiện dùng là không quá 90, 60 và 30 ngày.
- Lịch tái khám: `reminder_date = revisit_date - 2 ngày`. Tại ngày `current_date = reminder_date`, hiển thị nhắc hẹn. Nếu đã quá ngày tái khám thì chuyển trạng thái quá hạn; không tạo nhắc lặp vô hạn.
- Tất cả phép tính dùng ngày theo timezone của phòng khám và phải có test cho ngày hiện tại, ngày mai, đúng ngày hết hạn/tái khám và ngày đã quá hạn.
