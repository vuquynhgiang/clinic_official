-- Dữ liệu thuốc cho đơn thuốc quốc gia: số đăng ký lưu hành (ma_thuoc), hoạt chất và hàm lượng (biet_duoc), dạng bào chế, nhóm kê đơn, đơn vị kê đơn, đường dùng.
ALTER TABLE "medicines"
    ADD COLUMN "registration_number" VARCHAR(20),
    ADD COLUMN "active_ingredient" VARCHAR(500),
    ADD COLUMN "strength" VARCHAR(100),
    ADD COLUMN "dosage_form" VARCHAR(100),
    ADD COLUMN "prescription_group" VARCHAR(1) NOT NULL DEFAULT 'c',
    ADD COLUMN "prescribing_unit" VARCHAR(50),
    ADD COLUMN "administration_route" VARCHAR(100),
    ADD CONSTRAINT "medicines_prescription_group_check" CHECK ("prescription_group" IN ('c', 'h', 'n', 'y'));
CREATE INDEX "medicines_registration_number_idx" ON "medicines"("registration_number");
