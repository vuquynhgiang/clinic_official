CREATE TYPE "InventoryDocumentStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CLOSED', 'CANCELLED');
CREATE TYPE "InventoryDispatchType" AS ENUM ('HUY', 'TRA_NHA_CUNG_CAP');

CREATE TABLE "inventory_count_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "count_code" VARCHAR(100) NOT NULL,
    "count_date" DATE NOT NULL DEFAULT CURRENT_DATE,
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_count_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_count_documents_reason_check" CHECK (length(btrim("reason")) > 0)
);
CREATE UNIQUE INDEX "inventory_count_documents_count_code_key" ON "inventory_count_documents"("count_code");
CREATE UNIQUE INDEX "inventory_count_documents_confirm_idempotency_key_key" ON "inventory_count_documents"("confirm_idempotency_key");
CREATE INDEX "inventory_count_documents_status_created_idx" ON "inventory_count_documents"("status", "created_at");

CREATE TABLE "inventory_count_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "expected_qty" INTEGER NOT NULL,
    "actual_qty" INTEGER NOT NULL,
    CONSTRAINT "inventory_count_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_count_lines_expected_check" CHECK ("expected_qty" >= 0),
    CONSTRAINT "inventory_count_lines_actual_check" CHECK ("actual_qty" >= 0)
);
CREATE UNIQUE INDEX "inventory_count_line_document_ref_key" ON "inventory_count_lines"("document_id", "location_id", "medicine_id", "lot_id");
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_count_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_lot_medicine_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "inventory_transfer_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transfer_code" VARCHAR(100) NOT NULL,
    "transfer_date" DATE NOT NULL DEFAULT CURRENT_DATE,
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_transfer_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_transfer_documents_reason_check" CHECK (length(btrim("reason")) > 0)
);
CREATE UNIQUE INDEX "inventory_transfer_documents_transfer_code_key" ON "inventory_transfer_documents"("transfer_code");
CREATE UNIQUE INDEX "inventory_transfer_documents_confirm_idempotency_key_key" ON "inventory_transfer_documents"("confirm_idempotency_key");
CREATE UNIQUE INDEX "inventory_transfer_documents_operation_id_key" ON "inventory_transfer_documents"("operation_id");
CREATE INDEX "inventory_transfer_documents_status_created_idx" ON "inventory_transfer_documents"("status", "created_at");

CREATE TABLE "inventory_transfer_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "source_location_id" UUID NOT NULL,
    "destination_location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    CONSTRAINT "inventory_transfer_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_transfer_lines_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "inventory_transfer_lines_location_check" CHECK ("source_location_id" <> "destination_location_id")
);
CREATE UNIQUE INDEX "inventory_transfer_line_document_ref_key" ON "inventory_transfer_lines"("document_id", "source_location_id", "destination_location_id", "medicine_id", "lot_id");
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_transfer_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_destination_location_id_fkey" FOREIGN KEY ("destination_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_lot_medicine_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "inventory_dispatch_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dispatch_code" VARCHAR(100) NOT NULL,
    "dispatch_date" DATE NOT NULL DEFAULT CURRENT_DATE,
    "dispatch_type" "InventoryDispatchType" NOT NULL,
    "supplier_name" VARCHAR(200),
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_dispatch_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_dispatch_documents_reason_check" CHECK (length(btrim("reason")) > 0),
    CONSTRAINT "inventory_dispatch_documents_supplier_check" CHECK ("dispatch_type" <> 'TRA_NHA_CUNG_CAP' OR length(btrim(COALESCE("supplier_name", ''))) > 0)
);
CREATE UNIQUE INDEX "inventory_dispatch_documents_dispatch_code_key" ON "inventory_dispatch_documents"("dispatch_code");
CREATE UNIQUE INDEX "inventory_dispatch_documents_confirm_idempotency_key_key" ON "inventory_dispatch_documents"("confirm_idempotency_key");
CREATE UNIQUE INDEX "inventory_dispatch_documents_operation_id_key" ON "inventory_dispatch_documents"("operation_id");
CREATE INDEX "inventory_dispatch_documents_status_created_idx" ON "inventory_dispatch_documents"("status", "created_at");

CREATE TABLE "inventory_dispatch_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    CONSTRAINT "inventory_dispatch_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_dispatch_lines_quantity_check" CHECK ("quantity" > 0)
);
CREATE UNIQUE INDEX "inventory_dispatch_line_document_ref_key" ON "inventory_dispatch_lines"("document_id", "location_id", "medicine_id", "lot_id");
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_dispatch_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_lot_medicine_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;
