-- CreateEnum
CREATE TYPE "QueueTicketStatus" AS ENUM ('WAITING', 'IN_PROGRESS', 'CANCELLED');

-- CreateTable
CREATE TABLE "queue_tickets" (
    "id" UUID NOT NULL,
    "queue_date" DATE NOT NULL,
    "number" INTEGER NOT NULL,
    "patient_id" UUID NOT NULL,
    "appointment_id" UUID,
    "visit_id" UUID NOT NULL,
    "status" "QueueTicketStatus" NOT NULL DEFAULT 'WAITING',
    "called_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "idempotency_key" VARCHAR(100),
    "request_hash" CHAR(64),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "queue_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queue_number_sequences" (
    "queue_date" DATE NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "queue_number_sequences_pkey" PRIMARY KEY ("queue_date")
);

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_appointment_id_key" ON "queue_tickets"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_visit_id_key" ON "queue_tickets"("visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_idempotency_key_key" ON "queue_tickets"("idempotency_key");

-- CreateIndex
CREATE INDEX "queue_tickets_date_status_idx" ON "queue_tickets"("queue_date", "status");

-- CreateIndex
CREATE INDEX "queue_tickets_patient_date_idx" ON "queue_tickets"("patient_id", "queue_date");

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_date_number_key" ON "queue_tickets"("queue_date", "number");

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
