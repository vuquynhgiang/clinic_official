CREATE OR REPLACE FUNCTION enforce_inventory_ledger_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'inventory_ledger là append-only: không được % lịch sử kho (id %).', TG_OP, OLD.id
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "inventory_ledger_append_only_guard"
BEFORE UPDATE OR DELETE ON "inventory_ledger"
FOR EACH ROW
EXECUTE FUNCTION enforce_inventory_ledger_append_only();
