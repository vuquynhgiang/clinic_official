-- Dữ liệu bệnh nhân cho đơn thuốc quốc gia: định danh, thẻ BHYT, người giám hộ; cân nặng theo từng lần khám.
ALTER TABLE "patients"
    ADD COLUMN "national_id" VARCHAR(12),
    ADD COLUMN "health_id" VARCHAR(10),
    ADD COLUMN "insurance_number" VARCHAR(15),
    ADD COLUMN "guardian_name" VARCHAR(200),
    ADD COLUMN "guardian_phone" VARCHAR(50),
    ADD COLUMN "guardian_address" VARCHAR(500);

ALTER TABLE "clinical_visits" ADD COLUMN "weight_kg" REAL;
