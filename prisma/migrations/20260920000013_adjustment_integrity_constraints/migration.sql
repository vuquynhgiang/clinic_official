ALTER TABLE "inventory_ledger"
ADD CONSTRAINT "inventory_ledger_adjustment_fields_check" CHECK (
    ("type" = 'DIEU_CHINH' AND "reason" IS NOT NULL AND "adjustment_id" IS NOT NULL)
    OR ("type" <> 'DIEU_CHINH' AND "adjustment_id" IS NULL)
);

CREATE INDEX "inventory_ledger_adjustment_id_idx" ON "inventory_ledger"("adjustment_id");
