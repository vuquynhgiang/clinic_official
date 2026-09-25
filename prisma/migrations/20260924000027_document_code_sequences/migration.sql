CREATE TABLE "inventory_document_code_sequences" (
  "prefix" VARCHAR(20) NOT NULL,
  "last_number" INTEGER NOT NULL,
  CONSTRAINT "inventory_document_code_sequences_pkey" PRIMARY KEY ("prefix"),
  CONSTRAINT "inventory_document_code_sequences_last_number_positive_check" CHECK ("last_number" > 0)
);

-- Seed từ mã phiếu đã cấp bằng count + 1 để mã mới không trùng mã cũ.
INSERT INTO "inventory_document_code_sequences" ("prefix", "last_number")
SELECT "prefix", MAX("number")
FROM (
  SELECT substring("receipt_code" FROM '^(NK[0-9]{6}-)') AS "prefix", substring("receipt_code" FROM '-([0-9]{1,9})$')::integer AS "number"
    FROM "inventory_receipts" WHERE "receipt_code" ~ '^NK[0-9]{6}-[0-9]{1,9}$'
  UNION ALL
  SELECT substring("count_code" FROM '^(KK[0-9]{6}-)'), substring("count_code" FROM '-([0-9]{1,9})$')::integer
    FROM "inventory_count_documents" WHERE "count_code" ~ '^KK[0-9]{6}-[0-9]{1,9}$'
  UNION ALL
  SELECT substring("transfer_code" FROM '^(CK[0-9]{6}-)'), substring("transfer_code" FROM '-([0-9]{1,9})$')::integer
    FROM "inventory_transfer_documents" WHERE "transfer_code" ~ '^CK[0-9]{6}-[0-9]{1,9}$'
  UNION ALL
  SELECT substring("dispatch_code" FROM '^(XK[0-9]{6}-)'), substring("dispatch_code" FROM '-([0-9]{1,9})$')::integer
    FROM "inventory_dispatch_documents" WHERE "dispatch_code" ~ '^XK[0-9]{6}-[0-9]{1,9}$'
) AS "codes"
WHERE "number" > 0
GROUP BY "prefix";

ALTER TABLE "inventory_receipts"
  ADD COLUMN "create_idempotency_key" VARCHAR(100),
  ADD COLUMN "create_request_hash" CHAR(64),
  ADD CONSTRAINT "inventory_receipts_create_idempotency_pair_check"
    CHECK (("create_idempotency_key" IS NULL) = ("create_request_hash" IS NULL));

CREATE UNIQUE INDEX "inventory_receipts_create_idempotency_key_key" ON "inventory_receipts"("create_idempotency_key");
