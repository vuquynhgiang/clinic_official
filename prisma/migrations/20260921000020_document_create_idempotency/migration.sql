ALTER TABLE "inventory_count_documents"
  ADD COLUMN "create_idempotency_key" VARCHAR(100),
  ADD COLUMN "create_request_hash" CHAR(64);

ALTER TABLE "inventory_transfer_documents"
  ADD COLUMN "create_idempotency_key" VARCHAR(100),
  ADD COLUMN "create_request_hash" CHAR(64);

ALTER TABLE "inventory_dispatch_documents"
  ADD COLUMN "create_idempotency_key" VARCHAR(100),
  ADD COLUMN "create_request_hash" CHAR(64);

UPDATE "inventory_count_documents"
SET "create_idempotency_key" = 'legacy-count-' || "id"::text,
    "create_request_hash" = repeat('0', 64)
WHERE "create_idempotency_key" IS NULL;

UPDATE "inventory_transfer_documents"
SET "create_idempotency_key" = 'legacy-transfer-' || "id"::text,
    "create_request_hash" = repeat('0', 64)
WHERE "create_idempotency_key" IS NULL;

UPDATE "inventory_dispatch_documents"
SET "create_idempotency_key" = 'legacy-dispatch-' || "id"::text,
    "create_request_hash" = repeat('0', 64)
WHERE "create_idempotency_key" IS NULL;

ALTER TABLE "inventory_count_documents"
  ALTER COLUMN "create_idempotency_key" SET NOT NULL,
  ALTER COLUMN "create_request_hash" SET NOT NULL;

ALTER TABLE "inventory_transfer_documents"
  ALTER COLUMN "create_idempotency_key" SET NOT NULL,
  ALTER COLUMN "create_request_hash" SET NOT NULL;

ALTER TABLE "inventory_dispatch_documents"
  ALTER COLUMN "create_idempotency_key" SET NOT NULL,
  ALTER COLUMN "create_request_hash" SET NOT NULL;

CREATE UNIQUE INDEX "inventory_count_documents_create_idempotency_key_key"
  ON "inventory_count_documents" ("create_idempotency_key");
CREATE UNIQUE INDEX "inventory_transfer_documents_create_idempotency_key_key"
  ON "inventory_transfer_documents" ("create_idempotency_key");
CREATE UNIQUE INDEX "inventory_dispatch_documents_create_idempotency_key_key"
  ON "inventory_dispatch_documents" ("create_idempotency_key");
