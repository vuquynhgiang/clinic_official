ALTER TABLE "inventory_ledger" DROP CONSTRAINT "inventory_ledger_qty_delta_check";

ALTER TABLE "inventory_ledger"
ADD CONSTRAINT "inventory_ledger_qty_delta_check" CHECK (
    ("type" = 'NHAP' AND "qty_delta" > 0) OR
    ("type" = 'XUAT' AND "qty_delta" < 0) OR
    ("type" = 'DIEU_CHINH' AND "qty_delta" <> 0)
);
