ALTER TABLE "medicines"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "price_vnd" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reorder_threshold" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "medicines_active_name_idx" ON "medicines"("active", "name");

ALTER TABLE "medicines"
  ADD CONSTRAINT "medicines_price_vnd_nonnegative_check" CHECK ("price_vnd" >= 0),
  ADD CONSTRAINT "medicines_reorder_threshold_nonnegative_check" CHECK ("reorder_threshold" >= 0);
