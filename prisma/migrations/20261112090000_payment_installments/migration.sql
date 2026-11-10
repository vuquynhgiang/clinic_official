-- Thu một phần và công nợ: nhiều khoản thu trên một lượt khám.
DROP INDEX "visit_payments_one_paid_per_visit";

ALTER TABLE "visit_payments" ALTER COLUMN "method" DROP NOT NULL;
ALTER TABLE "visit_payments" ADD COLUMN "note" TEXT;

-- Có tiền thì có hình thức; ghi nợ toàn bộ (0 đồng) thì không có hình thức.
ALTER TABLE "visit_payments" ADD CONSTRAINT "visit_payments_method_check" CHECK (("amount" > 0) = ("method" IS NOT NULL));
