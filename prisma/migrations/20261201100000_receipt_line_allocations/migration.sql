-- Phiếu nhập: vị trí chuyển từ đầu phiếu xuống từng dòng (một dòng chia được vào nhiều vị trí).
CREATE TABLE "inventory_receipt_line_allocations" (
  "id" UUID NOT NULL, "line_id" UUID NOT NULL, "location_id" UUID NOT NULL, "quantity" INTEGER NOT NULL,
  CONSTRAINT "inventory_receipt_line_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_receipt_line_allocations_quantity_check" CHECK ("quantity" > 0)
);
CREATE UNIQUE INDEX "inventory_receipt_line_allocations_line_location_key" ON "inventory_receipt_line_allocations"("line_id", "location_id");
CREATE INDEX "inventory_receipt_line_allocations_location_idx" ON "inventory_receipt_line_allocations"("location_id");
ALTER TABLE "inventory_receipt_line_allocations" ADD CONSTRAINT "inventory_receipt_line_allocations_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "inventory_receipt_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_receipt_line_allocations" ADD CONSTRAINT "inventory_receipt_line_allocations_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phiếu cũ: mỗi dòng có đúng một phân bổ tại vị trí đầu phiếu cũ, toàn bộ số lượng của dòng (ledger và tồn không đổi).
INSERT INTO "inventory_receipt_line_allocations" ("id", "line_id", "location_id", "quantity")
SELECT gen_random_uuid(), l."id", r."location_id", l."quantity" FROM "inventory_receipt_lines" l JOIN "inventory_receipts" r ON r."id" = l."receipt_id";

ALTER TABLE "inventory_receipts" DROP COLUMN "location_id";
