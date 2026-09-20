ALTER TABLE "locations"
  ADD COLUMN "shelf_code" VARCHAR(20) NOT NULL DEFAULT 'A',
  ADD COLUMN "level" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "locations"
  ADD CONSTRAINT "locations_level_check" CHECK ("level" BETWEEN 1 AND 4);

CREATE UNIQUE INDEX "locations_warehouse_shelf_level_key" ON "locations"("warehouse", "shelf_code", "level");

ALTER TABLE "lots"
  ADD CONSTRAINT "lots_expired_date_valid_check" CHECK ("expired_date" IS NULL OR "expired_date" >= "first_received_date");
