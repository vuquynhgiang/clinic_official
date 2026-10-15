-- AlterTable
ALTER TABLE "clinical_visits" ADD COLUMN "cancel_reason" TEXT,
ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
ADD COLUMN "cancelled_by" UUID;
