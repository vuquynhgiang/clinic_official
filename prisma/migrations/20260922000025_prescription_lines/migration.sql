-- Story 3.4: dòng toa nháp với snapshot quy cách và giá.
CREATE TABLE "prescription_lines" (
    "id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "quantity_base" INTEGER NOT NULL,
    "unit_base_snapshot" "MedicineBaseUnit" NOT NULL,
    "conversion_unit_snapshot" INTEGER NOT NULL,
    "unit_price_vnd_snapshot" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "prescription_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prescription_lines_quantity_base_positive_check" CHECK ("quantity_base" > 0),
    CONSTRAINT "prescription_lines_conversion_unit_positive_check" CHECK ("conversion_unit_snapshot" > 0),
    CONSTRAINT "prescription_lines_unit_price_non_negative_check" CHECK ("unit_price_vnd_snapshot" >= 0)
);

CREATE INDEX "prescription_lines_order_idx" ON "prescription_lines"("prescription_id", "created_at", "id");
CREATE INDEX "prescription_lines_medicine_idx" ON "prescription_lines"("medicine_id");

ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_prescription_id_fkey"
  FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_medicine_id_fkey"
  FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
