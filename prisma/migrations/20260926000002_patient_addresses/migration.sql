ALTER TABLE "patients" ADD COLUMN "province_id" UUID;
ALTER TABLE "patients" ADD COLUMN "ward_id" UUID;
CREATE INDEX "patients_province_id_idx" ON "patients"("province_id");
CREATE INDEX "patients_ward_id_idx" ON "patients"("ward_id");
ALTER TABLE "patients" ADD CONSTRAINT "patients_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "patients" ADD CONSTRAINT "patients_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
