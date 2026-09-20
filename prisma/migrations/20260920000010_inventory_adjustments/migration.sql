ALTER TYPE "InventoryMovementType" ADD VALUE 'DIEU_CHINH';

CREATE TABLE "inventory_adjustment_requests" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "idempotency_key" varchar(100) NOT NULL,
    "request_hash" char(64) NOT NULL,
    "reason" text NOT NULL,
    "performed_by" varchar(200) NOT NULL,
    "result" jsonb,
    "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_adjustment_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inventory_adjustment_requests_idempotency_key_key" ON "inventory_adjustment_requests"("idempotency_key");

ALTER TABLE "inventory_ledger" ADD COLUMN "reason" text;
ALTER TABLE "inventory_ledger" ADD COLUMN "adjustment_id" uuid;

ALTER TABLE "inventory_ledger"
ADD CONSTRAINT "inventory_ledger_adjustment_id_fkey"
FOREIGN KEY ("adjustment_id") REFERENCES "inventory_adjustment_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
