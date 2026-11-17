-- Danh mục nhà cung cấp và liên kết một-nhiều với phiếu nhập (mỗi phiếu tối đa một nhà cung cấp).
CREATE TABLE "suppliers" (
  "id" UUID NOT NULL, "name" VARCHAR(200) NOT NULL, "tax_code" VARCHAR(20), "phone" VARCHAR(30), "address" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);
-- Tên không phân biệt hoa thường và khoảng trắng đầu/cuối: chặn trùng ở tầng DB, tạo nhanh ở phiếu nhập dùng lại bản ghi cũ.
CREATE UNIQUE INDEX "suppliers_name_lower_key" ON "suppliers" (lower(btrim("name")));
ALTER TABLE "inventory_receipts" ADD COLUMN "supplier_id" UUID;
CREATE INDEX "inventory_receipts_supplier_id_idx" ON "inventory_receipts"("supplier_id");
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
