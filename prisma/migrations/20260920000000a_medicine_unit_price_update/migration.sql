CREATE TYPE "MedicineBaseUnit" AS ENUM ('Hộp', 'Cái', 'Vỉ');

ALTER TABLE "medicines"
  ALTER COLUMN "unit_base" TYPE "MedicineBaseUnit"
  USING CASE upper(trim("unit_base"))
    WHEN 'HỘP' THEN 'Hộp'
    WHEN 'CÁI' THEN 'Cái'
    WHEN 'VỈ' THEN 'Vỉ'
    ELSE "unit_base"
  END::"MedicineBaseUnit";

ALTER TABLE "medicines"
  ADD COLUMN "purchase_price_vnd" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "conversion_unit" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "medicines"
  ADD CONSTRAINT "medicines_purchase_price_vnd_nonnegative_check" CHECK ("purchase_price_vnd" >= 0),
  ADD CONSTRAINT "medicines_conversion_unit_positive_check" CHECK ("conversion_unit" >= 1),
  ADD CONSTRAINT "medicines_piece_conversion_check" CHECK ("unit_base" <> 'Cái' OR "conversion_unit" = 1);
