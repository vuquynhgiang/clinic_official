CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "medicine_specifications"
  ADD CONSTRAINT "medicine_specifications_medicine_period_no_overlap"
  EXCLUDE USING gist (
    "medicine_id" WITH =,
    tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&
  );

ALTER TABLE "medicine_specifications"
  ADD CONSTRAINT "medicine_specifications_barcode_period_no_overlap"
  EXCLUDE USING gist (
    "barcode" WITH =,
    tstzrange("effective_from", COALESCE("effective_to", 'infinity'::timestamptz), '[)') WITH &&
  ) DEFERRABLE INITIALLY IMMEDIATE;
