-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'TRANSFER', 'CARD');
CREATE TYPE "PaymentStatus" AS ENUM ('PAID', 'VOIDED');

-- CreateTable
CREATE TABLE "visit_payments" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PAID',
    "paid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" UUID,
    "void_reason" TEXT,
    "void_key" VARCHAR(100),

    CONSTRAINT "visit_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visit_payments_amount_check" CHECK ("amount" >= 0)
);

CREATE UNIQUE INDEX "visit_payments_idempotency_key_key" ON "visit_payments"("idempotency_key");
CREATE UNIQUE INDEX "visit_payments_void_key_key" ON "visit_payments"("void_key");
CREATE INDEX "visit_payments_visit_idx" ON "visit_payments"("visit_id");
-- Mỗi lượt khám chỉ có tối đa một khoản thu đang hiệu lực (khoản đã hủy giữ lại làm lịch sử).
CREATE UNIQUE INDEX "visit_payments_one_paid_per_visit" ON "visit_payments"("visit_id") WHERE "status" = 'PAID';

-- AddForeignKey
ALTER TABLE "visit_payments" ADD CONSTRAINT "visit_payments_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
