CREATE TYPE "InventoryMovementType" AS ENUM ('NHAP', 'XUAT');

CREATE TABLE "medicines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(200) NOT NULL,
    "unit_base" VARCHAR(50) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "medicines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "locations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(100) NOT NULL,
    "warehouse" VARCHAR(100) NOT NULL,
    "storage_type" VARCHAR(50) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "locations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "locations_code_key" UNIQUE ("code")
);

CREATE TABLE "lots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "medicine_id" UUID NOT NULL,
    "lot_number" VARCHAR(100) NOT NULL,
    "expired_date" DATE,
    "first_received_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lots_id_medicine_id_key" UNIQUE ("id", "medicine_id"),
    CONSTRAINT "lots_medicine_id_lot_number_key" UNIQUE ("medicine_id", "lot_number"),
    CONSTRAINT "lots_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "inventory_ledger" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "InventoryMovementType" NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "qty_delta" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "performed_by" VARCHAR(200) NOT NULL,
    "performed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_ledger_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_ledger_idempotency_key_key" UNIQUE ("idempotency_key"),
    CONSTRAINT "inventory_ledger_qty_delta_check" CHECK (
      ("type" = 'NHAP' AND "qty_delta" > 0) OR
      ("type" = 'XUAT' AND "qty_delta" < 0)
    ),
    CONSTRAINT "inventory_ledger_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_ledger_lot_medicine_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "stock_by_location" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "qty_on_hand" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_by_location_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_location_medicine_lot_key" UNIQUE ("location_id", "medicine_id", "lot_id"),
    CONSTRAINT "stock_by_location_qty_nonnegative_check" CHECK ("qty_on_hand" >= 0),
    CONSTRAINT "stock_by_location_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_by_location_lot_medicine_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "lots_medicine_id_idx" ON "lots"("medicine_id");
CREATE INDEX "inventory_ledger_medicine_lot_idx" ON "inventory_ledger"("medicine_id", "lot_id");
CREATE INDEX "inventory_ledger_location_performed_at_idx" ON "inventory_ledger"("location_id", "performed_at");
CREATE INDEX "stock_medicine_lot_idx" ON "stock_by_location"("medicine_id", "lot_id");
