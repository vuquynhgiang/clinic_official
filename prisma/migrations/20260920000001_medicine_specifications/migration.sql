CREATE TABLE "medicine_specifications" (
  "id" UUID NOT NULL,
  "medicine_id" UUID NOT NULL,
  "barcode" VARCHAR(100),
  "unit_base" "MedicineBaseUnit" NOT NULL,
  "conversion_unit" INTEGER NOT NULL,
  "effective_from" TIMESTAMPTZ(6) NOT NULL,
  "effective_to" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medicine_specifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medicine_specifications_conversion_unit_check" CHECK ("conversion_unit" > 0),
  CONSTRAINT "medicine_specifications_effective_range_check" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "medicine_specifications_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "medicine_specifications_medicine_effective_idx" ON "medicine_specifications"("medicine_id", "effective_from");
CREATE INDEX "medicine_specifications_barcode_effective_idx" ON "medicine_specifications"("barcode", "effective_from");
CREATE UNIQUE INDEX "medicine_specifications_active_barcode_key" ON "medicine_specifications"("barcode") WHERE "barcode" IS NOT NULL AND "effective_to" IS NULL;

INSERT INTO "medicine_specifications" ("id", "medicine_id", "barcode", "unit_base", "conversion_unit", "effective_from")
SELECT gen_random_uuid(), "id", "barcode", "unit_base", "conversion_unit", "created_at"
FROM "medicines";
