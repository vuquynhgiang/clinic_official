-- D65: ngừng hồ sơ bệnh nhân trên giao diện, bắt buộc lý do; dùng lại thì xóa lý do.
ALTER TABLE "patients" ADD COLUMN "inactive_reason" TEXT;
ALTER TABLE "patients" ADD COLUMN "inactivated_at" TIMESTAMPTZ(6);
ALTER TABLE "patients" ADD COLUMN "inactivated_by" VARCHAR(200);
