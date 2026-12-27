-- D59 (EcosystemClinic): hủy phiếu nhập, chuyển, xuất đã xác nhận bằng bút toán đảo. Phiếu nhập có thêm trạng thái CANCELLED;
-- phiếu chuyển, xuất dùng CANCELLED sẵn có. voided_at khác null phân biệt "hủy sau xác nhận" với "hủy nháp".
ALTER TYPE "InventoryReceiptStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE "inventory_receipts" ADD COLUMN "void_reason" TEXT, ADD COLUMN "voided_at" TIMESTAMPTZ(6), ADD COLUMN "voided_by" VARCHAR(200);
ALTER TABLE "inventory_transfer_documents" ADD COLUMN "void_reason" TEXT, ADD COLUMN "voided_at" TIMESTAMPTZ(6), ADD COLUMN "voided_by" VARCHAR(200);
ALTER TABLE "inventory_dispatch_documents" ADD COLUMN "void_reason" TEXT, ADD COLUMN "voided_at" TIMESTAMPTZ(6), ADD COLUMN "voided_by" VARCHAR(200);

-- D60: phiếu trả nhà cung cấp chọn nhà cung cấp từ danh mục. supplier_name giữ bản chụp tên (và tên gõ tay của phiếu cũ).
ALTER TABLE "inventory_dispatch_documents" ADD COLUMN "supplier_id" UUID;
ALTER TABLE "inventory_dispatch_documents" ADD CONSTRAINT "inventory_dispatch_documents_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "inventory_dispatch_documents_supplier_idx" ON "inventory_dispatch_documents"("supplier_id");
