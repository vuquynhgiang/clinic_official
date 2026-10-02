-- Drop the redundant "_vnd" suffix from money columns; the whole system only ever stores VND.
-- PostgreSQL RENAME COLUMN auto-updates existing CHECK constraint definitions, so we only
-- need to rename the columns and (for consistency) the constraint names that embedded "_vnd".

ALTER TABLE "clinical_visits" RENAME COLUMN "service_fee_vnd" TO "service_fee";
ALTER TABLE "clinical_visits" RENAME CONSTRAINT "clinical_visits_service_fee_vnd_non_negative_check" TO "clinical_visits_service_fee_non_negative_check";
ALTER TABLE "clinical_visits" RENAME CONSTRAINT "clinical_visits_service_fee_vnd_step_check" TO "clinical_visits_service_fee_step_check";

ALTER TABLE "prescriptions" RENAME COLUMN "total_amount_vnd" TO "total_amount";
ALTER TABLE "prescriptions" RENAME CONSTRAINT "prescriptions_total_amount_vnd_non_negative_check" TO "prescriptions_total_amount_non_negative_check";

ALTER TABLE "prescription_lines" RENAME COLUMN "unit_price_vnd_snapshot" TO "unit_price_snapshot";

ALTER TABLE "medicines" RENAME COLUMN "price_vnd" TO "price";
ALTER TABLE "medicines" RENAME CONSTRAINT "medicines_price_vnd_nonnegative_check" TO "medicines_price_nonnegative_check";
ALTER TABLE "medicines" RENAME COLUMN "purchase_price_vnd" TO "purchase_price";
ALTER TABLE "medicines" RENAME CONSTRAINT "medicines_purchase_price_vnd_nonnegative_check" TO "medicines_purchase_price_nonnegative_check";

ALTER TABLE "inventory_receipt_lines" RENAME COLUMN "purchase_price_vnd" TO "purchase_price";
ALTER TABLE "inventory_receipt_lines" RENAME COLUMN "sale_price_vnd" TO "sale_price";
