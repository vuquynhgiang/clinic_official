ALTER TABLE "inventory_adjustment_requests"
ADD COLUMN IF NOT EXISTS "result" jsonb;
