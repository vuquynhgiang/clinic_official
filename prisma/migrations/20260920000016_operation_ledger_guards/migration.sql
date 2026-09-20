ALTER TABLE "inventory_operation_requests"
  ADD CONSTRAINT "inventory_operation_reason_nonblank_check"
  CHECK (btrim("reason") <> '');

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_reversal_delta_nonzero_check"
  CHECK (NOT "is_reversal" OR "qty_delta" <> 0);

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_reversal_operation_movement_check"
  CHECK (NOT "is_reversal" OR "type" IN ('CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP'));

CREATE OR REPLACE FUNCTION enforce_inventory_operation_ledger_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  operation_type_value "InventoryOperationType";
BEGIN
  IF NEW.operation_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT operation_type
    INTO operation_type_value
    FROM "inventory_operation_requests"
   WHERE id = NEW.operation_id;

  IF operation_type_value IS NULL THEN
    RAISE EXCEPTION 'Operation reference không tồn tại: %', NEW.operation_id;
  END IF;

  IF NEW.type = 'CHUYEN_VI_TRI' AND operation_type_value NOT IN ('TRANSFER', 'CORRECTION') THEN
    RAISE EXCEPTION 'Movement CHUYEN_VI_TRI không phù hợp operation type %', operation_type_value;
  ELSIF NEW.type = 'HUY' AND operation_type_value NOT IN ('DISPOSE', 'CORRECTION') THEN
    RAISE EXCEPTION 'Movement HUY không phù hợp operation type %', operation_type_value;
  ELSIF NEW.type = 'TRA_NHA_CUNG_CAP' AND operation_type_value NOT IN ('SUPPLIER_RETURN', 'CORRECTION') THEN
    RAISE EXCEPTION 'Movement TRA_NHA_CUNG_CAP không phù hợp operation type %', operation_type_value;
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER inventory_operation_ledger_guard
AFTER INSERT OR UPDATE OF "type", "operation_id"
ON "inventory_ledger"
DEFERRABLE INITIALLY IMMEDIATE
FOR EACH ROW
EXECUTE FUNCTION enforce_inventory_operation_ledger_guard();
