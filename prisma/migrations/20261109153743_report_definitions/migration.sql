-- CreateTable
CREATE TABLE "report_definitions" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "dataset_key" VARCHAR(60) NOT NULL,
    "dataset_version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "owner_id" UUID NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "create_idempotency_key" VARCHAR(100) NOT NULL,
    "create_request_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "report_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_definitions_create_idempotency_key_key" ON "report_definitions"("create_idempotency_key");

-- CreateIndex
CREATE INDEX "report_definitions_owner_updated_idx" ON "report_definitions"("owner_id", "updated_at");

-- CreateIndex
CREATE INDEX "report_definitions_shared_updated_idx" ON "report_definitions"("shared", "updated_at");
