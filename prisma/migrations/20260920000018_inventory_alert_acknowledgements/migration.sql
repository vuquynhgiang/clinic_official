CREATE TYPE "InventoryAlertSeverity" AS ENUM ('EXPIRED', 'TODAY', 'WITHIN_30', 'WITHIN_60', 'WITHIN_90');

CREATE TABLE "inventory_alert_acknowledgements" (
    "id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "severity" "InventoryAlertSeverity" NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_alert_acknowledgements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inventory_alert_ack_doctor_lot_severity_key" ON "inventory_alert_acknowledgements"("doctor_id", "lot_id", "severity");
CREATE INDEX "inventory_alert_ack_lot_severity_idx" ON "inventory_alert_acknowledgements"("lot_id", "severity");

ALTER TABLE "inventory_alert_acknowledgements" ADD CONSTRAINT "inventory_alert_acknowledgements_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_alert_acknowledgements" ADD CONSTRAINT "inventory_alert_acknowledgements_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
