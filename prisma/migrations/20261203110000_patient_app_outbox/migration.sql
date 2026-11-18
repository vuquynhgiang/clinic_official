CREATE TABLE "patient_app_outbox" (
    "id" BIGSERIAL NOT NULL,
    "patient_id" UUID NOT NULL,
    "entity_type" VARCHAR(10) NOT NULL,
    "entity_id" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "patient_app_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "patient_app_outbox_entity_idx" ON "patient_app_outbox"("entity_type", "entity_id");
ALTER TABLE "patient_app_outbox" ADD CONSTRAINT "patient_app_outbox_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
