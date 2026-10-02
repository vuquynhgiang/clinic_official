CREATE TABLE "prescription_dispense_requests" (
  "idempotency_key" VARCHAR(100) NOT NULL,
  "visit_id" UUID NOT NULL,
  "prescription_id" UUID NOT NULL,
  "clinic_date" VARCHAR(10) NOT NULL,
  "result" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "prescription_dispense_requests_pkey" PRIMARY KEY ("idempotency_key"),
  CONSTRAINT "prescription_dispense_requests_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "prescription_dispense_requests_prescription_idx" ON "prescription_dispense_requests"("prescription_id");
