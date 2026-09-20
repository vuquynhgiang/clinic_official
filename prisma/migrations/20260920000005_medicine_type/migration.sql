CREATE TYPE "MedicineType" AS ENUM ('Thuốc uống', 'Thuốc tiêm', 'Dụng cụ y tế');
ALTER TABLE "medicines" ADD COLUMN "medicine_type" "MedicineType" NOT NULL DEFAULT 'Thuốc uống';
