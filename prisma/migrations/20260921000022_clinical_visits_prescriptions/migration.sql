-- Story 3.2: tạo aggregate lượt khám nháp và toa thuốc nháp.
CREATE TYPE "VisitStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');
CREATE TYPE "PrescriptionStatus" AS ENUM ('DRAFT', 'PENDING_DISPENSE', 'CONFIRMED', 'CANCELLED');

CREATE TABLE "clinical_visits" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_date" DATE NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "clinical_visits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "prescriptions" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "total_amount_vnd" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "prescriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "visit_create_requests" (
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "visit_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_create_requests_pkey" PRIMARY KEY ("idempotency_key")
);

CREATE UNIQUE INDEX "prescriptions_visit_id_key" ON "prescriptions"("visit_id");
CREATE INDEX "clinical_visits_patient_date_idx" ON "clinical_visits"("patient_id", "visit_date");
CREATE INDEX "clinical_visits_status_date_idx" ON "clinical_visits"("status", "visit_date");
CREATE INDEX "visit_create_requests_visit_idx" ON "visit_create_requests"("visit_id");

ALTER TABLE "clinical_visits" ADD CONSTRAINT "clinical_visits_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visit_create_requests" ADD CONSTRAINT "visit_create_requests_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
