ALTER TABLE "inventory_receipts"
  ADD COLUMN "receipt_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN "notes" TEXT;
