ALTER TABLE "inventory_ledger"
  DROP CONSTRAINT "inventory_ledger_operation_fields_check";

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_operation_fields_check" CHECK (
    ("type" IN ('CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP') AND "operation_id" IS NOT NULL AND "reason" IS NOT NULL)
    OR ("type" NOT IN ('CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP') AND "operation_id" IS NULL)
  );
