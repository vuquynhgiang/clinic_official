
-- CreateEnum
CREATE TYPE "AssistantDraftType" AS ENUM ('RECEIPT', 'DISPATCH');

-- CreateEnum
CREATE TYPE "AssistantDraftStatus" AS ENUM ('PENDING_CONFIRMATION', 'CONFIRMED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "assistant_uploads" (
    "id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "proposal" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assistant_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_drafts" (
    "id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "type" "AssistantDraftType" NOT NULL,
    "status" "AssistantDraftStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "payload" JSONB NOT NULL,
    "warnings" JSONB NOT NULL,
    "source_upload_id" UUID,
    "document_id" UUID,
    "document_code" VARCHAR(100),
    "confirm_idempotency_key" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "assistant_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assistant_uploads_doctor_created_idx" ON "assistant_uploads"("doctor_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_drafts_confirm_idempotency_key_key" ON "assistant_drafts"("confirm_idempotency_key");

-- CreateIndex
CREATE INDEX "assistant_drafts_doctor_status_created_idx" ON "assistant_drafts"("doctor_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "assistant_uploads" ADD CONSTRAINT "assistant_uploads_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_drafts" ADD CONSTRAINT "assistant_drafts_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

