-- Nền cho kết nối Hệ thống đơn thuốc quốc gia: cấu hình cơ sở (một dòng) và hồ sơ hành nghề của bác sĩ.
CREATE TABLE "national_rx_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "facility_insurance_code" VARCHAR(5),
    "facility_link_code" VARCHAR(50),
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "national_rx_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "national_rx_settings_singleton" CHECK ("id" = 1),
    CONSTRAINT "national_rx_settings_ready" CHECK (NOT "enabled" OR ("facility_insurance_code" IS NOT NULL AND "facility_link_code" IS NOT NULL))
);

ALTER TABLE "doctor_accounts"
    ADD COLUMN "practice_license_no" VARCHAR(50),
    ADD COLUMN "national_rx_code" VARCHAR(50),
    ADD COLUMN "specialty" VARCHAR(200);
CREATE UNIQUE INDEX "doctor_accounts_national_rx_code_key" ON "doctor_accounts"("national_rx_code");
