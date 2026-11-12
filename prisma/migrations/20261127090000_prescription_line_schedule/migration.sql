ALTER TABLE "prescription_lines"
  ADD COLUMN "dose_schedule" JSONB,
  ADD COLUMN "meal_relation" VARCHAR(10),
  ADD COLUMN "as_needed" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "prescription_lines_meal_relation_check" CHECK ("meal_relation" IS NULL OR "meal_relation" IN ('BEFORE','AFTER','WITH','FASTING','BEDTIME')),
  ADD CONSTRAINT "prescription_lines_schedule_exclusive" CHECK ("dose_schedule" IS NULL OR ("dose_per_time" IS NULL AND "times_per_day" IS NULL));
