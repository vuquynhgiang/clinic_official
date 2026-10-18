-- Khôi phục các ràng buộc ở tầng database (CHECK, trigger, exclusion, index đặc biệt)
-- đã bị mất khi squash lịch sử migration thành một init migration (e666bb6).
-- Idempotent: DROP ... IF EXISTS trước khi tạo lại để chạy được cả trên DB đã có sẵn các guard này.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CHECK constraints
ALTER TABLE "clinical_visits" DROP CONSTRAINT IF EXISTS "clinical_visits_service_fee_non_negative_check";
ALTER TABLE "clinical_visits" ADD CONSTRAINT "clinical_visits_service_fee_non_negative_check" CHECK ((service_fee >= 0));

ALTER TABLE "clinical_visits" DROP CONSTRAINT IF EXISTS "clinical_visits_service_fee_step_check";
ALTER TABLE "clinical_visits" ADD CONSTRAINT "clinical_visits_service_fee_step_check" CHECK (((service_fee % 1000) = 0));

ALTER TABLE "inventory_count_documents" DROP CONSTRAINT IF EXISTS "inventory_count_documents_reason_check";
ALTER TABLE "inventory_count_documents" ADD CONSTRAINT "inventory_count_documents_reason_check" CHECK ((length(btrim(reason)) > 0));

ALTER TABLE "inventory_count_lines" DROP CONSTRAINT IF EXISTS "inventory_count_lines_actual_check";
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_actual_check" CHECK ((actual_qty >= 0));

ALTER TABLE "inventory_count_lines" DROP CONSTRAINT IF EXISTS "inventory_count_lines_expected_check";
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_expected_check" CHECK ((expected_qty >= 0));

ALTER TABLE "inventory_dispatch_documents" DROP CONSTRAINT IF EXISTS "inventory_dispatch_documents_reason_check";
ALTER TABLE "inventory_dispatch_documents" ADD CONSTRAINT "inventory_dispatch_documents_reason_check" CHECK ((length(btrim(reason)) > 0));

ALTER TABLE "inventory_dispatch_documents" DROP CONSTRAINT IF EXISTS "inventory_dispatch_documents_supplier_check";
ALTER TABLE "inventory_dispatch_documents" ADD CONSTRAINT "inventory_dispatch_documents_supplier_check" CHECK (((dispatch_type <> 'TRA_NHA_CUNG_CAP'::"InventoryDispatchType") OR (length(btrim((COALESCE(supplier_name, ''::character varying))::text)) > 0)));

ALTER TABLE "inventory_dispatch_lines" DROP CONSTRAINT IF EXISTS "inventory_dispatch_lines_quantity_check";
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_quantity_check" CHECK ((quantity > 0));

ALTER TABLE "inventory_document_code_sequences" DROP CONSTRAINT IF EXISTS "inventory_document_code_sequences_last_number_positive_check";
ALTER TABLE "inventory_document_code_sequences" ADD CONSTRAINT "inventory_document_code_sequences_last_number_positive_check" CHECK ((last_number > 0));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_adjustment_fields_check_v2";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_adjustment_fields_check_v2" CHECK ((((type = 'DIEU_CHINH'::"InventoryMovementType") AND (reason IS NOT NULL) AND (adjustment_id IS NOT NULL)) OR ((type <> 'DIEU_CHINH'::"InventoryMovementType") AND (adjustment_id IS NULL))));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_adjustment_fields_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_adjustment_fields_check" CHECK ((((type = 'DIEU_CHINH'::"InventoryMovementType") AND (reason IS NOT NULL) AND (adjustment_id IS NOT NULL)) OR ((type <> 'DIEU_CHINH'::"InventoryMovementType") AND (adjustment_id IS NULL))));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_operation_fields_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_operation_fields_check" CHECK ((((type = ANY (ARRAY['CHUYEN_VI_TRI'::"InventoryMovementType", 'HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"])) AND (operation_id IS NOT NULL) AND (reason IS NOT NULL)) OR ((type <> ALL (ARRAY['CHUYEN_VI_TRI'::"InventoryMovementType", 'HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"])) AND (operation_id IS NULL))));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_operation_reason_nonblank_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_operation_reason_nonblank_check" CHECK ((((type = ANY (ARRAY['DIEU_CHINH'::"InventoryMovementType", 'CHUYEN_VI_TRI'::"InventoryMovementType", 'HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"])) AND (reason IS NOT NULL) AND (btrim(reason) <> ''::text)) OR (type <> ALL (ARRAY['DIEU_CHINH'::"InventoryMovementType", 'CHUYEN_VI_TRI'::"InventoryMovementType", 'HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"]))));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_qty_delta_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_qty_delta_check" CHECK ((((type = 'NHAP'::"InventoryMovementType") AND (qty_delta > 0)) OR ((type = 'XUAT'::"InventoryMovementType") AND (qty_delta < 0)) OR ((type = 'DIEU_CHINH'::"InventoryMovementType") AND (qty_delta <> 0)) OR ((type = 'CHUYEN_VI_TRI'::"InventoryMovementType") AND (qty_delta <> 0)) OR ((type = ANY (ARRAY['HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"])) AND (qty_delta <> 0) AND ((qty_delta < 0) OR (is_reversal = true)))));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_reversal_delta_nonzero_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_reversal_delta_nonzero_check" CHECK (((NOT is_reversal) OR (qty_delta <> 0)));

ALTER TABLE "inventory_ledger" DROP CONSTRAINT IF EXISTS "inventory_ledger_reversal_operation_movement_check";
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_reversal_operation_movement_check" CHECK (((NOT is_reversal) OR (type = ANY (ARRAY['CHUYEN_VI_TRI'::"InventoryMovementType", 'HUY'::"InventoryMovementType", 'TRA_NHA_CUNG_CAP'::"InventoryMovementType"]))));

ALTER TABLE "inventory_operation_requests" DROP CONSTRAINT IF EXISTS "inventory_operation_reason_nonblank_check";
ALTER TABLE "inventory_operation_requests" ADD CONSTRAINT "inventory_operation_reason_nonblank_check" CHECK ((btrim(reason) <> ''::text));

ALTER TABLE "inventory_receipts" DROP CONSTRAINT IF EXISTS "inventory_receipts_create_idempotency_pair_check";
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_create_idempotency_pair_check" CHECK (((create_idempotency_key IS NULL) = (create_request_hash IS NULL)));

ALTER TABLE "inventory_transfer_documents" DROP CONSTRAINT IF EXISTS "inventory_transfer_documents_reason_check";
ALTER TABLE "inventory_transfer_documents" ADD CONSTRAINT "inventory_transfer_documents_reason_check" CHECK ((length(btrim(reason)) > 0));

ALTER TABLE "inventory_transfer_lines" DROP CONSTRAINT IF EXISTS "inventory_transfer_lines_location_check";
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_location_check" CHECK ((source_location_id <> destination_location_id));

ALTER TABLE "inventory_transfer_lines" DROP CONSTRAINT IF EXISTS "inventory_transfer_lines_quantity_check";
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_quantity_check" CHECK ((quantity > 0));

ALTER TABLE "locations" DROP CONSTRAINT IF EXISTS "locations_level_check";
ALTER TABLE "locations" ADD CONSTRAINT "locations_level_check" CHECK (((level >= 1) AND (level <= 4)));

ALTER TABLE "lots" DROP CONSTRAINT IF EXISTS "lots_expired_date_valid_check";
ALTER TABLE "lots" ADD CONSTRAINT "lots_expired_date_valid_check" CHECK (((expired_date IS NULL) OR (expired_date >= first_received_date)));

ALTER TABLE "medicine_specifications" DROP CONSTRAINT IF EXISTS "medicine_specifications_conversion_unit_check";
ALTER TABLE "medicine_specifications" ADD CONSTRAINT "medicine_specifications_conversion_unit_check" CHECK ((conversion_unit > 0));

ALTER TABLE "medicine_specifications" DROP CONSTRAINT IF EXISTS "medicine_specifications_effective_range_check";
ALTER TABLE "medicine_specifications" ADD CONSTRAINT "medicine_specifications_effective_range_check" CHECK (((effective_to IS NULL) OR (effective_to > effective_from)));

ALTER TABLE "medicines" DROP CONSTRAINT IF EXISTS "medicines_conversion_unit_positive_check";
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_conversion_unit_positive_check" CHECK ((conversion_unit >= 1));

ALTER TABLE "medicines" DROP CONSTRAINT IF EXISTS "medicines_piece_conversion_check";
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_piece_conversion_check" CHECK (((unit_base <> 'Cái'::"MedicineBaseUnit") OR (conversion_unit = 1)));

ALTER TABLE "medicines" DROP CONSTRAINT IF EXISTS "medicines_price_nonnegative_check";
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_price_nonnegative_check" CHECK ((price >= 0));

ALTER TABLE "medicines" DROP CONSTRAINT IF EXISTS "medicines_purchase_price_nonnegative_check";
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_purchase_price_nonnegative_check" CHECK ((purchase_price >= 0));

ALTER TABLE "medicines" DROP CONSTRAINT IF EXISTS "medicines_reorder_threshold_nonnegative_check";
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_reorder_threshold_nonnegative_check" CHECK ((reorder_threshold >= 0));

ALTER TABLE "prescription_lines" DROP CONSTRAINT IF EXISTS "prescription_lines_conversion_unit_positive_check";
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_conversion_unit_positive_check" CHECK ((conversion_unit_snapshot > 0));

ALTER TABLE "prescription_lines" DROP CONSTRAINT IF EXISTS "prescription_lines_quantity_base_positive_check";
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_quantity_base_positive_check" CHECK ((quantity_base > 0));

ALTER TABLE "prescription_lines" DROP CONSTRAINT IF EXISTS "prescription_lines_unit_price_non_negative_check";
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_unit_price_non_negative_check" CHECK ((unit_price_snapshot >= 0));

ALTER TABLE "prescriptions" DROP CONSTRAINT IF EXISTS "prescriptions_total_amount_non_negative_check";
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_total_amount_non_negative_check" CHECK ((total_amount >= 0));

ALTER TABLE "stock_by_location" DROP CONSTRAINT IF EXISTS "stock_by_location_qty_nonnegative_check";
ALTER TABLE "stock_by_location" ADD CONSTRAINT "stock_by_location_qty_nonnegative_check" CHECK ((qty_on_hand >= 0));

-- Không chồng chéo hiệu lực quy cách thuốc
ALTER TABLE "medicine_specifications" DROP CONSTRAINT IF EXISTS "medicine_specifications_medicine_period_no_overlap";
ALTER TABLE "medicine_specifications"
  ADD CONSTRAINT "medicine_specifications_medicine_period_no_overlap"
  EXCLUDE USING gist (
    "medicine_id" WITH =,
    tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&
  );

ALTER TABLE "medicine_specifications" DROP CONSTRAINT IF EXISTS "medicine_specifications_barcode_period_no_overlap";
ALTER TABLE "medicine_specifications"
  ADD CONSTRAINT "medicine_specifications_barcode_period_no_overlap"
  EXCLUDE USING gist (
    "barcode" WITH =,
    tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&
  ) DEFERRABLE INITIALLY IMMEDIATE;

-- Index đặc biệt Prisma không biểu diễn được
CREATE UNIQUE INDEX IF NOT EXISTS "medicine_specifications_active_barcode_key"
  ON "medicine_specifications"("barcode")
  WHERE "barcode" IS NOT NULL AND "effective_to" IS NULL;

DROP INDEX IF EXISTS "lots_medicine_id_lot_number_expired_date_key";
CREATE UNIQUE INDEX "lots_medicine_id_lot_number_expired_date_key"
  ON "lots"("medicine_id", "lot_number", "expired_date") NULLS NOT DISTINCT;

CREATE OR REPLACE FUNCTION public.enforce_inventory_ledger_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'inventory_ledger là append-only: không được % lịch sử kho (id %).', TG_OP, OLD.id
    USING ERRCODE = 'restrict_violation';
END;
$function$
;

CREATE OR REPLACE FUNCTION public.enforce_inventory_operation_ledger_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
$function$
;

DROP TRIGGER IF EXISTS "inventory_ledger_append_only_guard" ON "inventory_ledger";
CREATE TRIGGER "inventory_ledger_append_only_guard"
BEFORE UPDATE OR DELETE ON "inventory_ledger"
FOR EACH ROW
EXECUTE FUNCTION enforce_inventory_ledger_append_only();

DROP TRIGGER IF EXISTS inventory_operation_ledger_guard ON "inventory_ledger";
CREATE CONSTRAINT TRIGGER inventory_operation_ledger_guard
AFTER INSERT OR UPDATE OF "type", "operation_id"
ON "inventory_ledger"
DEFERRABLE INITIALLY IMMEDIATE
FOR EACH ROW
EXECUTE FUNCTION enforce_inventory_operation_ledger_guard();
