---
title: 'Danh mục thuốc dùng chung (dữ liệu Cục Quản lý Dược) - thiết kế'
type: 'planning'
created: '2026-11-27'
status: 'đã duyệt (2026-11-27); bước 6 (ICD-10) xong; chờ file Excel mẫu cho bước 1-5'
related: 'EcosystemClinic docs/BMAD_MedPharma_SaaS_Kit_v3/02_AI_DEVELOPMENT/specs/sprint-2/00-decisions.md (D30, D31); sso-nhieu-phong-kham-thiet-ke.md'
---

# Danh mục thuốc dùng chung

## 1. Mục tiêu

Phòng khám mới không phải gõ lại thông tin chuẩn của từng thuốc. Khi thêm thuốc, người dùng tìm theo tên, số đăng ký hoặc hoạt chất trong **một danh mục chuẩn dùng chung** (nguồn: công bố giấy đăng ký thuốc của Cục Quản lý Dược), chọn một dòng, và các trường chuẩn được điền sẵn. Phòng khám chỉ khai phần của riêng mình: giá mua, giá bán, đơn vị bán, quy đổi, ngưỡng tồn.

**Không thuộc phạm vi:**
- Chép sẵn cả danh mục chuẩn vào danh mục thuốc của từng phòng khám (mỗi nơi chỉ dùng vài trăm thuốc; chép hàng chục nghìn dòng làm danh mục rối, nhân dữ liệu theo số phòng khám).
- Coi danh mục chuẩn là nguồn chắc chắn về **tình trạng lưu hành**: nguồn chỉ công bố số đăng ký gốc, chưa gồm thay đổi, đính chính, thu hồi (trang nguồn tự ghi rõ). Danh mục chỉ để gợi ý và điền sẵn.
- Tự động cào trang nguồn. Dữ liệu được nạp từ file Excel tải bằng tay từ nút "Excel" của trang (mục 11).

## 2. Hiện trạng (đã đọc code)

| | TH Clinic | Ecosystem |
|---|---|---|
| Danh mục riêng của phòng khám | `medicines` (theo tenant): tên, đơn vị, quy đổi, giá, ngưỡng tồn, mã vạch, và trường đơn thuốc quốc gia: số đăng ký, hoạt chất, hàm lượng, dạng bào chế, nhóm kê đơn, đơn vị kê đơn, đường dùng, bảo quản. Gắn với tồn kho, lô, toa. | `tenant_drugs` (theo tenant, RLS): tên, mã quốc gia, hoạt chất, hàm lượng, dạng bào chế, đơn vị. Không gắn tồn kho hay toa của TH Clinic. |
| Danh mục chuẩn | Không có. Mỗi phòng khám tự nhập file CSV "dữ liệu đơn thuốc quốc gia" (`medicine-national-import.ts`) để bổ sung trường quốc gia cho thuốc của mình. | `drug_catalog` (không `tenant_id`, tenant chỉ đọc) theo **D30/D31 đã chốt 2026-11-06**: mã quốc gia, tên, hoạt chất, hàm lượng, dạng bào chế, đơn vị. Nạp bằng lệnh `npm run seed:catalog -w api` từ CSV, chạy lại được (upsert theo mã). Hiện 5 dòng mẫu, chưa có màn quản trị. |

Nguồn (`https://dichvucong.dav.gov.vn/congbothuoc/index`, Cục Quản lý Dược) cho tra cứu theo: Số GPLH (số đăng ký), Tên thuốc, Hoạt chất, Hàm lượng, Dạng bào chế, Quy cách đóng gói, Tiêu chuẩn, Tên công ty đăng ký, Tên công ty sản xuất, Số quyết định, Năm cấp, Phân loại, Loại nhóm thuốc, Danh mục thuốc thu hồi, Số đăng ký cũ; có nút "Excel". Có trang riêng cho danh mục thuốc không kê đơn (`/congbothuockhongkedon/index`). Chưa thấy cột ngày hết hạn số đăng ký.

**Phát hiện kèm theo (lỗi có sẵn, cần sửa riêng):** ở database dùng chung, `icd10_codes` là bảng dùng chung nhưng màn "Nhập file CSV" mã bệnh của TỪNG phòng khám (`diagnosis-catalog.ts`) ghi thẳng vào đó, nên một phòng khám nhập file làm đổi danh mục mã bệnh của mọi phòng khám. Danh mục thuốc dùng chung trong thiết kế này tránh đúng lỗi đó (mục 8); ICD-10 nên đi theo cùng mô hình.

**Cập nhật sau khi khảo sát nguồn (2026-11-27):**
- Nút "Excel" chỉ hiện với tài khoản được cấp quyền (`ng-if="vm.excelPermission"`), nên người dùng thường không thấy.
- Trang lấy dữ liệu qua API công khai `POST https://dichvucong.dav.gov.vn/api/services/app/soDangKy/GetAllPublicServerPaging` (thân: `filterText`, `SoDangKyThuoc` bộ lọc, `KichHoat: true`, `skipCount`, `maxResultCount`), trả `{ result: { totalCount, items } }`. Riêng từ khóa "Paracetamol" có 2.233 kết quả.
- Mỗi bản ghi có: số đăng ký (`soDangKy`, `soDangKyCu`), tên thuốc, hoạt chất, hàm lượng (có thể trống), dạng bào chế, quy cách đóng gói, tiêu chuẩn, tuổi thọ, công ty đăng ký và sản xuất kèm nước và địa chỉ, số quyết định, đợt cấp, **ngày cấp và ngày hết hạn số đăng ký**, cờ **đã rút số đăng ký** (`isDaRutSoDangKy`), phân loại. Như vậy cảnh báo số đăng ký hết hạn hoặc bị rút LÀM ĐƯỢC.
- Bộ mẫu 50 thuốc (Paracetamol, Amoxicillin, Ibuprofen, Omeprazole, Metformin, Cetirizin) đã lấy bằng 6 request để làm dữ liệu thử.
- Chưa quyết: nạp TOÀN BỘ danh mục qua API này (nhiều nghìn trang) hay xin dữ liệu chính thức từ Cục. API không có điều khoản sử dụng công bố; nếu nạp qua API thì chạy chậm, giãn cách, ngoài giờ cao điểm, chỉ từ phía quản trị nền tảng, và ghi rõ nguồn.

## 3. Quyết định kiến trúc (đề xuất)

1. **Bản gốc ở Ecosystem** (`drug_catalog`), đúng D30/D31: nền tảng là nơi quản lý dữ liệu dùng chung; super admin nạp và sửa trên trang quản trị.
2. **TH Clinic giữ bản sao chỉ đọc** trong một bảng dùng chung (không `tenant_id`), kéo định kỳ phần thay đổi từ Ecosystem. Tra cứu khi thêm thuốc chạy trên bản sao này, nên **không phụ thuộc Ecosystem lúc làm việc** (đúng nguyên tắc phòng khám vẫn làm việc được khi Ecosystem không với tới).
3. **Danh mục riêng của phòng khám vẫn là `medicines` của TH Clinic** (gắn tồn kho, lô, toa). `tenant_drugs` của Ecosystem dừng phát triển, để không có hai nơi cùng quản lý thuốc của một phòng khám.
4. **Quy tắc dữ liệu (theo quy ước không lưu bản sao song song nguồn):**
   - Trường phòng khám có thể chỉnh và dùng trong nghiệp vụ (tên, số đăng ký, hoạt chất, hàm lượng, dạng bào chế) được **điền sẵn một lần** khi chọn từ danh mục chuẩn, sau đó là dữ liệu của phòng khám (có thể sửa; đơn thuốc quốc gia đọc từ đây như hiện nay).
   - Trường chỉ để tham khảo (công ty đăng ký, công ty sản xuất, nước sản xuất, quy cách đóng gói, số quyết định, năm cấp, tiêu chuẩn, phân loại) **không chép** vào `medicines`: đọc qua liên kết `medicines.national_drug_id`.

## 4. Mô hình dữ liệu

### Ecosystem: mở rộng `drug_catalog`

```
drug_catalog
  id uuid PK
  national_code varchar(30) UNIQUE      -- giữ (D31): khóa nạp; = số GPLH đã chuẩn hóa khi nguồn là Cục QLD
  registration_number varchar(30)       -- số GPLH như trong nguồn
  previous_registration_number varchar(30)
  name, active_ingredient, strength, dosage_form, base_unit   -- đã có
  packaging varchar(300)                -- quy cách đóng gói, vd "Hộp 10 vỉ x 10 viên"
  registrant_company varchar(300), registrant_country varchar(100)
  manufacturer_company varchar(300), manufacturer_country varchar(100)
  decision_number varchar(60), issued_year int
  standard varchar(100), classification varchar(100), drug_group varchar(100)
  otc boolean NULL                      -- thuộc danh mục không kê đơn (nếu nạp được nguồn đó)
  recalled boolean NOT NULL DEFAULT false  -- nằm trong danh mục thu hồi của nguồn
  is_active boolean                     -- đã có
  source varchar(40), source_updated_at timestamptz, last_seen_import_id uuid
  updated_at timestamptz NOT NULL DEFAULT now()   -- con trỏ đồng bộ

drug_catalog_imports (mới): id, file_name, row_count, created, updated, unchanged, errors, imported_by, created_at
```

Tên cột chính xác chốt theo file Excel thật của nguồn (mục 11). Dòng không còn trong file mới **không bị xóa** (bản ghi cũ có thể đang được liên kết); chỉ ghi `last_seen_import_id` để biết dòng nào không còn được công bố.

### TH Clinic

```
national_drugs (mới, DÙNG CHUNG: không tenant_id, không RLS)
  id uuid PK                 -- = drug_catalog.id bên Ecosystem
  các cột như trên (bản sao), updated_at
  chỉ mục tìm kiếm: lower(unaccent(name)), registration_number, lower(unaccent(active_ingredient))

national_drug_sync_state (mới, dùng chung, một dòng): cursor_updated_at, cursor_id, last_run_at, last_error

medicines + national_drug_id uuid NULL   -- liên kết tới bản sao; không khóa ngoại cứng (bản sao có thể được nạp lại)
```

Ở chế độ database riêng (một phòng khám một DB), các bảng giống hệt và đồng bộ theo từng DB.

## 5. Nạp dữ liệu (Ecosystem, super admin)

Trang mới **"Danh mục thuốc dùng chung"** trong khu vực quản trị nền tảng:
- Danh sách, tìm theo tên/SĐK/hoạt chất/công ty, xem chi tiết, sửa từng dòng (ghi audit), đánh dấu ngừng dùng.
- **Nhập file Excel tải từ trang Cục**: tải lên -> xem trước (thêm mới / thay đổi kèm trường đổi / không đổi / lỗi theo dòng) -> xác nhận -> ghi `drug_catalog_imports`. Khớp theo số GPLH chuẩn hóa. Chạy lại được bất kỳ lúc nào để cập nhật. Dùng lại cách làm của tính năng nhập Excel vừa xong ở TH Clinic (đọc theo tên cột, xem trước, kiểm tra lại khi xác nhận).
- Lệnh `seed:catalog` giữ cho test và môi trường mới.
- Quyền: chỉ vai trò nền tảng có quyền mới (`catalog.platform.manage`), mặc định SUPER_ADMIN.

## 6. Đồng bộ sang TH Clinic

- Ecosystem thêm `GET /catalog/drugs/changes?after=<updated_at>|<id>&limit=` trả các dòng đổi sau con trỏ (kể cả dòng bị ngừng dùng). Xác thực bằng khóa dịch vụ (bất kỳ tenant nào; dữ liệu không riêng tư).
- TH Clinic kéo theo con trỏ trong `national_drug_sync_state`. **Ghi vào bảng dùng chung cần quyền mà vai trò ứng dụng không có** (giống `tenants`): việc kéo chạy trong tiến trình có quyền quản trị: thêm vào dịch vụ cấp phát (`provision-server`) một tác vụ định kỳ, hoặc một lệnh chạy theo lịch. Ứng dụng web chỉ đọc.
- Tần suất: mỗi ngày một lần, và chạy ngay khi super admin vừa nạp file (Ecosystem gọi một endpoint "có cập nhật" của dịch vụ cấp phát; lỗi thì đợi lượt hằng ngày).
- Lần đầu kéo toàn bộ theo trang.
- **Đã làm (27/11/2026):** nút "Đồng bộ ngay" ở Super Admin (thanh công cụ danh sách danh mục thuốc và sau khi nạp file), kèm trạng thái bản sao (số thuốc, lần đồng bộ, lỗi gần nhất). Ecosystem gọi `POST /national-drugs/sync` / `GET /national-drugs/status` của dịch vụ cấp phát bằng token cấp phát; dịch vụ kéo `changes` bằng chính token đó (Ecosystem nhận token cấp phát như một khóa máy chủ nền tảng), nên không cần khóa dịch vụ của phòng khám nào. Khóa tư vấn chặn chạy chồng (409). Mỗi lần bấm ghi audit `drug_catalog.sync`. Chưa làm: lịch chạy hằng ngày, tự đồng bộ ngay sau khi nạp file (hiện là một nút bấm tiếp).

## 7. Dùng trong TH Clinic

- **Form thêm/sửa thuốc:** ô "Tìm trong danh mục quốc gia" (gõ tên, SĐK hoặc hoạt chất, không dấu). Chọn một dòng thì điền sẵn tên, số đăng ký, hoạt chất, hàm lượng, dạng bào chế, gợi ý đơn vị và **số quy đổi từ quy cách đóng gói** (vd "Hộp 10 vỉ x 10 viên" -> 100), và lưu `national_drug_id`. Thông tin tham khảo (công ty đăng ký, sản xuất, quy cách, số quyết định, năm cấp) hiện chỉ đọc dưới form. Không tìm thấy thì khai tay như hiện nay.
- **Danh mục thuốc:** cột/nhãn "Đã liên kết danh mục quốc gia"; dòng liên kết tới thuốc nguồn đánh dấu thu hồi hoặc không còn được công bố thì hiện ghi chú màu nhạt (không dùng khối cảnh báo tô màu).
- **Nhập Excel danh mục thuốc** (đã làm): dòng có số đăng ký khớp danh mục chuẩn thì tự liên kết và điền các trường còn trống.
- **Màn "Nhập dữ liệu đơn thuốc quốc gia" (CSV theo phòng khám)** được thay bằng nút "Liên kết hàng loạt với danh mục quốc gia" (khớp theo số đăng ký hoặc tên + hàm lượng, xem trước rồi xác nhận). Giữ màn cũ đến khi màn mới ổn định.
- **Quầy dược (sau):** nếu nguồn có danh mục không kê đơn, đánh dấu được thuốc bán không cần toa.

## 8. Phân quyền và cách ly

- `national_drugs`, `national_drug_sync_state` là bảng dùng chung: vai trò ứng dụng `thclinic_app` **chỉ được SELECT** (thu hồi INSERT/UPDATE/DELETE như `tenants`); thêm vào danh sách bảng dùng chung của `scripts/tenancy/audit.mjs` và kiểm tra quyền chỉ đọc.
- Không phòng khám nào sửa được danh mục chuẩn; muốn sửa thì báo super admin (hoặc sửa bản riêng của mình sau khi điền sẵn).
- Sửa kèm theo: áp cùng mô hình cho ICD-10 (bản gốc ở nền tảng, phòng khám chỉ đọc), thu hồi quyền ghi `icd10_codes` của vai trò ứng dụng ở database dùng chung.

## 9. Kế hoạch

| Bước | Nội dung | Repo | Ước lượng |
|---|---|---|---|
| 0 | Lấy file Excel mẫu từ nguồn, chốt cột, số dòng, giới hạn xuất, điều kiện sử dụng | — | chờ file |
| 1 | Mở rộng `drug_catalog`, bảng lịch sử nạp, endpoint `changes` | Ecosystem | 1 ngày |
| 2 | Trang super admin: danh sách, sửa, nhập Excel có xem trước | Ecosystem | 2 ngày |
| 3 | `national_drugs` + đồng bộ trong tiến trình quản trị, quyền chỉ đọc, audit | TH Clinic | 1–1,5 ngày |
| 4 | Form thuốc: tìm và điền sẵn, gợi ý quy đổi, thông tin tham khảo; liên kết khi nhập Excel | TH Clinic | 1,5 ngày |
| 5 | Liên kết hàng loạt thay màn CSV cũ; nhãn thu hồi | TH Clinic | 1 ngày |
| 6 | Sửa ICD-10 dùng chung theo cùng mô hình | cả hai | 1 ngày |

Tổng khoảng 7–8 ngày công sau khi có file mẫu.

## 10. Cần chủ dự án quyết định

1. Bản gốc ở Ecosystem, TH Clinic giữ bản sao chỉ đọc (đề xuất), hay TH Clinic gọi thẳng API của Ecosystem mỗi lần tìm (đơn giản hơn nhưng phụ thuộc Ecosystem khi đang làm việc)?
2. `tenant_drugs` của Ecosystem dừng phát triển, danh mục riêng chỉ ở TH Clinic (đề xuất)?
3. Ai được nạp và sửa danh mục chuẩn: chỉ SUPER_ADMIN (đề xuất) hay thêm một vai trò nền tảng riêng?
4. Làm luôn bước 6 (sửa ICD-10 dùng chung) trong đợt này không? Đây là lỗi cách ly đang có ở database dùng chung (đề xuất: có, làm trước).
5. Cần nạp danh mục thuốc không kê đơn ngay đợt này, hay để sau?

### Quyết định đã chốt (2026-11-27)

Theo đề xuất: (1) bản gốc ở Ecosystem, TH Clinic giữ bản sao chỉ đọc; (2) `tenant_drugs` dừng phát triển; (3) chỉ SUPER_ADMIN nạp và sửa danh mục chuẩn; (4) sửa lỗi ICD-10 dùng chung trước; (5) danh mục thuốc không kê đơn để sau.

## 11. Chưa xác minh

- Điều kiện sử dụng dữ liệu (trang không có điều khoản; chỉ có "Chính sách bảo mật"); tổng số bản ghi của toàn bộ nguồn; giới hạn tốc độ của API.
- Tổng số bản ghi của nguồn (trang không hiển thị khi chưa chạy JavaScript).
- Danh mục thuốc không kê đơn có xuất được tương tự không.
- Ước lượng là đọc code mà ra, chưa tách task chi tiết.
