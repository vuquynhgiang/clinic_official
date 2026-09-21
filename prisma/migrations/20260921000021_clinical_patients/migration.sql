CREATE TYPE "PatientGender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN');

CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "patient_code" VARCHAR(30) NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "gender" "PatientGender" NOT NULL DEFAULT 'UNKNOWN',
    "birth_date" DATE,
    "birth_year" INTEGER,
    "phone_raw" VARCHAR(50),
    "phone_normalized" VARCHAR(30),
    "address" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "patient_code_sequences" (
    "sequence_date" DATE NOT NULL,
    "last_number" INTEGER NOT NULL,
    CONSTRAINT "patient_code_sequences_pkey" PRIMARY KEY ("sequence_date")
);

CREATE TABLE "patient_create_requests" (
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "patient_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patient_create_requests_pkey" PRIMARY KEY ("idempotency_key")
);

CREATE UNIQUE INDEX "patients_patient_code_key" ON "patients"("patient_code");
CREATE INDEX "patients_full_name_idx" ON "patients"("full_name");
CREATE INDEX "patients_phone_normalized_idx" ON "patients"("phone_normalized");
CREATE INDEX "patients_created_at_idx" ON "patients"("created_at");
CREATE INDEX "patient_create_requests_patient_idx" ON "patient_create_requests"("patient_id");

ALTER TABLE "patient_create_requests" ADD CONSTRAINT "patient_create_requests_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
