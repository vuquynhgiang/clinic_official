-- Danh mục chuẩn cho đơn thuốc quốc gia: hình thức điều trị (MA_LOAI_KCB), ICD-10 (chương và mã bệnh), chẩn đoán nhiều dòng theo ICD-10 của từng lần khám.
CREATE TABLE "treatment_forms" (
    "code" VARCHAR(2) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "note" VARCHAR(500),
    "active" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "treatment_forms_pkey" PRIMARY KEY ("code")
);
-- Hình thức đang dùng cho phòng khám ngoại trú bật sẵn (01, 02, 05, 07, 08); các mã nội trú và lưu động tắt, bật thêm ở Danh mục chung.
INSERT INTO "treatment_forms" ("code", "name", "note", "active", "sort_order") VALUES
    ('01', 'Khám bệnh', 'Chỉ đến khám, không có chỉ định nhập viện hay ngoại trú.', true, 1),
    ('02', 'Điều trị ngoại trú', 'Áp dụng cho các bệnh lý thông thường, cấp tính.', true, 2),
    ('03', 'Điều trị nội trú', 'Nằm viện nội trú qua đêm.', false, 3),
    ('04', 'Điều trị ban ngày', 'Nội trú ban ngày, không lưu trú qua đêm.', false, 4),
    ('05', 'Điều trị ngoại trú dài ngày (chỉ nhận thuốc)', 'Cấp phát thuốc định kỳ cho bệnh mạn tính.', true, 5),
    ('06', 'Lưu người bệnh tại Trạm y tế / Phòng khám đa khoa', 'Theo dõi, lưu bệnh nhân tại tuyến cơ sở.', false, 6),
    ('07', 'Nhận thuốc theo lịch hẹn', 'Cấp thuốc theo lịch hẹn của cơ sở y tế.', true, 7),
    ('08', 'Điều trị ngoại trú dài ngày (có can thiệp DVKT)', 'Điều trị mạn tính có kèm theo dịch vụ kỹ thuật.', true, 8),
    ('09', 'Điều trị nội trú dưới 04 giờ (chuyển viện, tử vong, xin về)', 'Nội trú thời gian ngắn do chuyển tuyến khẩn cấp hoặc tử vong.', false, 9),
    ('10', 'Các hình thức điều trị đặc thù khác', 'Hình thức đặc thù không thuộc các nhóm trên.', false, 10),
    ('11', 'Khám bệnh, chữa bệnh lưu động', 'Tổ chức khám chữa bệnh lưu động ngoài cơ sở.', false, 11),
    ('12', 'Khám bệnh, chữa bệnh tại nhà', 'Cung cấp dịch vụ y tế tại nhà người bệnh.', false, 12),
    ('13', 'Khám bệnh, chữa bệnh theo mô hình Y học gia đình', 'Khám chữa bệnh theo nguyên lý y học gia đình.', false, 13);

CREATE TABLE "icd10_chapters" (
    "chapter" VARCHAR(6) NOT NULL,
    "range_code" VARCHAR(12) NOT NULL,
    "name" VARCHAR(300) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    CONSTRAINT "icd10_chapters_pkey" PRIMARY KEY ("chapter")
);
INSERT INTO "icd10_chapters" ("chapter", "range_code", "name", "sort_order") VALUES
    ('I', 'A00–B99', 'Các bệnh nhiễm khuẩn và ký sinh trùng', 1),
    ('II', 'C00–D48', 'Khối u tân sinh', 2),
    ('III', 'D50–D89', 'Bệnh của máu, cơ quan tạo máu và các rối loạn cơ chế miễn dịch', 3),
    ('IV', 'E00–E90', 'Bệnh nội tiết, dinh dưỡng và chuyển hóa', 4),
    ('V', 'F00–F99', 'Rối loạn tâm thần và hành vi', 5),
    ('VI', 'G00–G99', 'Bệnh của hệ thần kinh', 6),
    ('VII', 'H00–H59', 'Bệnh của mắt và phần phụ thuộc', 7),
    ('VIII', 'H60–H95', 'Bệnh của tai và mỏm chũm', 8),
    ('IX', 'I00–I99', 'Bệnh của hệ tuần hoàn', 9),
    ('X', 'J00–J99', 'Bệnh của hệ hô hấp', 10),
    ('XI', 'K00–K93', 'Bệnh của hệ tiêu hóa', 11),
    ('XII', 'L00–L99', 'Bệnh của da và mô dưới da', 12),
    ('XIII', 'M00–M99', 'Bệnh của hệ cơ xương khớp và mô liên kết', 13),
    ('XIV', 'N00–N99', 'Bệnh của hệ tiết niệu - sinh dục', 14),
    ('XV', 'O00–O99', 'Thai nghén, sinh đẻ và hậu sản', 15),
    ('XVI', 'P00–P96', 'Một số bệnh lý khởi phát trong thời kỳ chu sinh', 16),
    ('XVII', 'Q00–Q99', 'Dị tật bẩm sinh, biến dạng và bất thường nhiễm sắc thể', 17),
    ('XVIII', 'R00–R99', 'Các triệu chứng, dấu hiệu và kết quả lâm sàng, xét nghiệm bất thường', 18),
    ('XIX', 'S00–T98', 'Chấn thương, ngộ độc và một số hậu quả khác do nguyên nhân bên ngoài', 19),
    ('XX', 'V01–Y98', 'Nguyên nhân bên ngoài của bệnh tật và tử vong', 20),
    ('XXI', 'Z00–Z99', 'Các yếu tố ảnh hưởng đến tình trạng sức khỏe và tiếp xúc với dịch vụ y tế', 21),
    ('XXII', 'U00–U99', 'Mã dùng cho các mục đích đặc biệt (COVID-19...)', 22);

CREATE TABLE "icd10_codes" (
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(500) NOT NULL,
    "chapter" VARCHAR(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "icd10_codes_pkey" PRIMARY KEY ("code")
);
CREATE INDEX "icd10_codes_name_idx" ON "icd10_codes"("name");

CREATE TABLE "visit_diagnoses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "visit_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "icd_code" VARCHAR(10) NOT NULL,
    "icd_name" VARCHAR(500) NOT NULL,
    "conclusion" VARCHAR(2000) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "visit_diagnoses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_diagnoses_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "visit_diagnoses_visit_idx" ON "visit_diagnoses"("visit_id", "position");

ALTER TABLE "clinical_visits" ADD COLUMN "treatment_form" VARCHAR(2);
