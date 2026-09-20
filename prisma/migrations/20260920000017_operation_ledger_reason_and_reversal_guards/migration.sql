ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_operation_reason_nonblank_check"
  CHECK (
    ("type" IN ('DIEU_CHINH', 'CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP') AND "reason" IS NOT NULL AND btrim("reason") <> '')
    OR "type" NOT IN ('DIEU_CHINH', 'CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP')
  );

ALTER TABLE "inventory_ledger"
  DROP CONSTRAINT "inventory_ledger_qty_delta_check";

ALTER TABLE "inventory_ledger"
  ADD CONSTRAINT "inventory_ledger_qty_delta_check" CHECK (
    ("type" = 'NHAP' AND "qty_delta" > 0) OR
    ("type" = 'XUAT' AND "qty_delta" < 0) OR
    ("type" = 'DIEU_CHINH' AND "qty_delta" <> 0) OR
    ("type" = 'CHUYEN_VI_TRI' AND "qty_delta" <> 0) OR
    ("type" IN ('HUY', 'TRA_NHA_CUNG_CAP') AND "qty_delta" <> 0 AND ("qty_delta" < 0 OR "is_reversal" = true))
  );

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

  IF NEW.is_reversal AND operation_type_value <> 'CORRECTION' THEN
    RAISE EXCEPTION 'Ledger reversal chỉ được ghi trong CORRECTION operation';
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
