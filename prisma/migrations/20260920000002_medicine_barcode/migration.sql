ALTER TABLE "medicines"
  ADD COLUMN "barcode" VARCHAR(100);

CREATE UNIQUE INDEX "medicines_barcode_key" ON "medicines"("barcode");
