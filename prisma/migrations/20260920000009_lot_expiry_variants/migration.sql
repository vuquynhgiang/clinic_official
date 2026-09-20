ALTER TABLE "lots" DROP CONSTRAINT "lots_medicine_id_lot_number_key";

CREATE UNIQUE INDEX "lots_medicine_id_lot_number_expired_date_key"
  ON "lots"("medicine_id", "lot_number", "expired_date");
