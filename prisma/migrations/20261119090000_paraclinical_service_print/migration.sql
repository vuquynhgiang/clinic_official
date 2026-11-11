-- Kết luận mặc định và cấu hình in kết quả riêng của từng dịch vụ cận lâm sàng.
ALTER TABLE "paraclinical_services" ADD COLUMN "default_conclusion" VARCHAR(1000), ADD COLUMN "print_config" JSONB;
