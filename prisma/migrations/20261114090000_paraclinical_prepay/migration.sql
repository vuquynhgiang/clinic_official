-- B4: thu trước tiền cận lâm sàng (cấu hình theo từng phòng khám).
CREATE TYPE "PaymentKind" AS ENUM ('REGULAR', 'PARACLINICAL_PREPAY');

ALTER TABLE "visit_payments" ADD COLUMN "kind" "PaymentKind" NOT NULL DEFAULT 'REGULAR';
ALTER TABLE "paraclinical_orders" ADD COLUMN "prepay_required" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenant_settings" ADD COLUMN "paraclinical_pay_timing" VARCHAR(20) NOT NULL DEFAULT 'AT_END';
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_paraclinical_pay_timing_check" CHECK ("paraclinical_pay_timing" IN ('AT_END', 'BEFORE_PERFORMING'));
