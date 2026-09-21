-- Story 3.3: nội dung khám và phí dịch vụ của lượt khám nháp.
ALTER TABLE "clinical_visits"
    ADD COLUMN "reason_for_visit" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "symptoms" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "exam_findings" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "diagnosis" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "conclusion" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "recommendation" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "service_fee_vnd" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "clinical_visits"
    ADD CONSTRAINT "clinical_visits_service_fee_vnd_non_negative_check" CHECK ("service_fee_vnd" >= 0),
    ADD CONSTRAINT "clinical_visits_service_fee_vnd_step_check" CHECK ("service_fee_vnd" % 1000 = 0);
