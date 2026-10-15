-- AlterTable
ALTER TABLE "clinical_visits" ADD COLUMN "reopen_reason" TEXT,
ADD COLUMN "reopened_at" TIMESTAMPTZ(6);
