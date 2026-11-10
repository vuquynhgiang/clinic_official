-- AlterTable
ALTER TABLE "visit_payments" ADD COLUMN "receipt_code" VARCHAR(20);
CREATE UNIQUE INDEX "visit_payments_receipt_code_key" ON "visit_payments"("receipt_code");
