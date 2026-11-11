ALTER TABLE "prescription_lines"
  ADD COLUMN "dose_per_time" DECIMAL(8,2),
  ADD COLUMN "times_per_day" INTEGER,
  ADD COLUMN "days" INTEGER,
  ADD CONSTRAINT "prescription_lines_dose_positive" CHECK (
    ("dose_per_time" IS NULL OR "dose_per_time" > 0)
    AND ("times_per_day" IS NULL OR "times_per_day" > 0)
    AND ("days" IS NULL OR "days" > 0)
  );

CREATE TABLE "national_prescriptions" (
  "id" UUID NOT NULL,
  "prescription_id" UUID NOT NULL,
  "group_code" VARCHAR(1) NOT NULL,
  "code" VARCHAR(14) NOT NULL,
  "status" VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voided_at" TIMESTAMPTZ(6),
  CONSTRAINT "national_prescriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "national_prescriptions_group_check" CHECK ("group_code" IN ('c','h','n','y')),
  CONSTRAINT "national_prescriptions_status_check" CHECK ("status" IN ('ACTIVE','VOID')),
  CONSTRAINT "national_prescriptions_code_format" CHECK ("code" ~ '^[0-9A-Za-z]{5}[0-9]{7}-[chny]$'),
  CONSTRAINT "national_prescriptions_prescription_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "national_prescriptions_code_key" ON "national_prescriptions"("code");
CREATE INDEX "national_prescriptions_prescription_idx" ON "national_prescriptions"("prescription_id", "status");
-- Mỗi toa chỉ có tối đa một mã còn hiệu lực cho mỗi nhóm.
CREATE UNIQUE INDEX "national_prescriptions_active_group_key" ON "national_prescriptions"("prescription_id", "group_code") WHERE "status" = 'ACTIVE';
