ALTER TYPE "InventoryReceiptStatus" ADD VALUE 'CONFIRMED';

UPDATE "inventory_receipts"
SET "status" = 'CONFIRMED'
WHERE "status" = 'CLOSED';
