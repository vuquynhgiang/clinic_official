-- CreateEnum
CREATE TYPE "ParaclinicalOrderStatus" AS ENUM ('ORDERED', 'IN_PROGRESS', 'RESULTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "paraclinical_services" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "price" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "paraclinical_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "paraclinical_services_price_check" CHECK ("price" >= 0)
);
CREATE UNIQUE INDEX "paraclinical_services_code_key" ON "paraclinical_services"("code");

CREATE TABLE "paraclinical_orders" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "service_code" VARCHAR(30) NOT NULL,
    "service_name" VARCHAR(200) NOT NULL,
    "price" INTEGER NOT NULL,
    "status" "ParaclinicalOrderStatus" NOT NULL DEFAULT 'ORDERED',
    "ordered_by" UUID NOT NULL,
    "ordered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_by" UUID,
    "started_at" TIMESTAMPTZ(6),
    "result_text" TEXT,
    "resulted_by" UUID,
    "resulted_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "idempotency_key" VARCHAR(100) NOT NULL,

    CONSTRAINT "paraclinical_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "paraclinical_orders_price_check" CHECK ("price" >= 0),
    -- Đã có kết quả thì có người và giờ ghi; đã hủy thì có lý do.
    CONSTRAINT "paraclinical_orders_result_check" CHECK ("status" <> 'RESULTED' OR ("resulted_at" IS NOT NULL AND "result_text" IS NOT NULL)),
    CONSTRAINT "paraclinical_orders_cancel_check" CHECK ("status" <> 'CANCELLED' OR ("cancel_reason" IS NOT NULL AND "cancelled_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "paraclinical_orders_idempotency_key_key" ON "paraclinical_orders"("idempotency_key");
CREATE INDEX "paraclinical_orders_visit_idx" ON "paraclinical_orders"("visit_id", "ordered_at");
CREATE INDEX "paraclinical_orders_status_idx" ON "paraclinical_orders"("status", "ordered_at");

ALTER TABLE "paraclinical_orders" ADD CONSTRAINT "paraclinical_orders_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paraclinical_orders" ADD CONSTRAINT "paraclinical_orders_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "paraclinical_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "visit_attachments" ADD COLUMN "order_id" UUID;
ALTER TABLE "visit_attachments" ADD CONSTRAINT "visit_attachments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "paraclinical_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "visit_attachments_order_idx" ON "visit_attachments"("order_id");
