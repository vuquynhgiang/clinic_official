ALTER TYPE "InventoryMovementType" ADD VALUE 'CHUYEN_VI_TRI';
ALTER TYPE "InventoryMovementType" ADD VALUE 'HUY';
ALTER TYPE "InventoryMovementType" ADD VALUE 'TRA_NHA_CUNG_CAP';

CREATE TYPE "InventoryOperationType" AS ENUM ('TRANSFER', 'DISPOSE', 'SUPPLIER_RETURN', 'CORRECTION');

CREATE TABLE "inventory_operation_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "operation_type" "InventoryOperationType" NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "reason" TEXT NOT NULL,
    "performed_by" VARCHAR(200) NOT NULL,
    "corrects_operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_operation_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_operation_requests_corrects_operation_id_fkey"
      FOREIGN KEY ("corrects_operation_id") REFERENCES "inventory_operation_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "inventory_operation_requests_idempotency_key_key"
  ON "inventory_operation_requests"("idempotency_key");
CREATE UNIQUE INDEX "inventory_operation_requests_corrects_operation_id_key"
  ON "inventory_operation_requests"("corrects_operation_id");
CREATE INDEX "inventory_operation_type_created_idx"
  ON "inventory_operation_requests"("operation_type", "created_at");

ALTER TABLE "inventory_ledger" ADD COLUMN "operation_id" UUID;
ALTER TABLE "inventory_ledger" ADD COLUMN "is_reversal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_operation_id_fkey"
  FOREIGN KEY ("operation_id") REFERENCES "inventory_operation_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "inventory_ledger_operation_id_idx" ON "inventory_ledger"("operation_id");

ALTER TABLE "inventory_ledger"
  DROP CONSTRAINT "inventory_ledger_qty_delta_check";
ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_qty_delta_check" CHECK (
    ("type" = 'NHAP' AND "qty_delta" > 0) OR
    ("type" = 'XUAT' AND "qty_delta" < 0) OR
    ("type" = 'DIEU_CHINH' AND "qty_delta" <> 0) OR
    ("type" = 'CHUYEN_VI_TRI' AND "qty_delta" <> 0) OR
    ("type" IN ('HUY', 'TRA_NHA_CUNG_CAP') AND ("qty_delta" < 0 OR "is_reversal" = true))
  );

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_operation_fields_check" CHECK (
    ("type" IN ('CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP') AND "operation_id" IS NOT NULL)
    OR ("type" NOT IN ('CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP') AND "operation_id" IS NULL)
  );

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_adjustment_fields_check_v2" CHECK (
    ("type" = 'DIEU_CHINH' AND "reason" IS NOT NULL AND "adjustment_id" IS NOT NULL)
    OR ("type" <> 'DIEU_CHINH' AND "adjustment_id" IS NULL)
  );
