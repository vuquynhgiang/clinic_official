-- Hạn mức credit Trợ lý AI mỗi tài khoản mỗi tháng, đặt ở Thông tin doanh nghiệp; NULL = không giới hạn.
ALTER TABLE "tenant_settings" ADD COLUMN "assistant_monthly_credits" INTEGER;
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_assistant_monthly_credits_check" CHECK ("assistant_monthly_credits" IS NULL OR "assistant_monthly_credits" >= 0);
