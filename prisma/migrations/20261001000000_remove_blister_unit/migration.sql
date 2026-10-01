-- Remove the unused "Vỉ" value from MedicineBaseUnit.
-- Any existing rows using "Vỉ" are migrated to "Hộp" first.

CREATE TYPE "MedicineBaseUnit_new" AS ENUM ('Hộp', 'Cái');

UPDATE "medicines" SET "unit_base" = 'Hộp' WHERE "unit_base" = 'Vỉ';
UPDATE "medicine_specifications" SET "unit_base" = 'Hộp' WHERE "unit_base" = 'Vỉ';
UPDATE "prescription_lines" SET "unit_base_snapshot" = 'Hộp' WHERE "unit_base_snapshot" = 'Vỉ';

-- This check constraint references the old enum type by name, so it must be
-- dropped before the column type changes and recreated afterwards.
ALTER TABLE "medicines" DROP CONSTRAINT "medicines_piece_conversion_check";

ALTER TABLE "medicines" ALTER COLUMN "unit_base" TYPE "MedicineBaseUnit_new" USING ("unit_base"::text::"MedicineBaseUnit_new");
ALTER TABLE "medicine_specifications" ALTER COLUMN "unit_base" TYPE "MedicineBaseUnit_new" USING ("unit_base"::text::"MedicineBaseUnit_new");
ALTER TABLE "prescription_lines" ALTER COLUMN "unit_base_snapshot" TYPE "MedicineBaseUnit_new" USING ("unit_base_snapshot"::text::"MedicineBaseUnit_new");

DROP TYPE "MedicineBaseUnit";
ALTER TYPE "MedicineBaseUnit_new" RENAME TO "MedicineBaseUnit";

ALTER TABLE "medicines" ADD CONSTRAINT "medicines_piece_conversion_check" CHECK (("unit_base" <> 'Cái'::"MedicineBaseUnit") OR ("conversion_unit" = 1));
