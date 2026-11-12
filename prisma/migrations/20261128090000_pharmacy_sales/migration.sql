-- Tách xuất kho và tiền thuốc khỏi hoàn thành phiếu khám: bán thuốc tại quầy dược.
ALTER TABLE "prescriptions" ADD COLUMN "billed_with_visit" BOOLEAN NOT NULL DEFAULT false;
-- Toa của phiếu đã hoàn thành hoặc hủy theo quy trình cũ giữ nguyên cách tính cũ (đã trừ kho, tiền toa nằm trong tiền phải thu của phiếu).
UPDATE "prescriptions" SET "billed_with_visit" = true
WHERE "visit_id" IN (SELECT "id" FROM "clinical_visits" WHERE "status" IN ('CONFIRMED', 'CANCELLED'));

CREATE TABLE "pharmacy_sales" (
  "id" UUID NOT NULL,
  "sale_code" VARCHAR(20) NOT NULL,
  "visit_id" UUID NOT NULL,
  "prescription_id" UUID NOT NULL,
  "status" VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  "payment_method" "PaymentMethod" NOT NULL,
  "sold_by" UUID NOT NULL,
  "sold_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voided_at" TIMESTAMPTZ(6),
  "voided_by" UUID,
  "void_reason" TEXT,
  "idempotency_key" VARCHAR(100) NOT NULL,
  CONSTRAINT "pharmacy_sales_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pharmacy_sales_status_check" CHECK ("status" IN ('ACTIVE', 'VOID')),
  CONSTRAINT "pharmacy_sales_prescription_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "pharmacy_sales_sale_code_key" ON "pharmacy_sales"("sale_code");
CREATE UNIQUE INDEX "pharmacy_sales_idempotency_key_key" ON "pharmacy_sales"("idempotency_key");
CREATE INDEX "pharmacy_sales_visit_idx" ON "pharmacy_sales"("visit_id", "status");
CREATE INDEX "pharmacy_sales_sold_at_idx" ON "pharmacy_sales"("sold_at");

CREATE TABLE "pharmacy_sale_lines" (
  "id" UUID NOT NULL,
  "sale_id" UUID NOT NULL,
  "prescription_line_id" UUID NOT NULL,
  "medicine_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price_snapshot" INTEGER NOT NULL,
  "allocations" JSONB NOT NULL,
  CONSTRAINT "pharmacy_sale_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pharmacy_sale_lines_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "pharmacy_sale_lines_sale_fkey" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "pharmacy_sale_lines_sale_idx" ON "pharmacy_sale_lines"("sale_id");
CREATE INDEX "pharmacy_sale_lines_prescription_line_idx" ON "pharmacy_sale_lines"("prescription_line_id");

CREATE TABLE "pharmacy_sale_sequences" (
  "sequence_date" DATE NOT NULL,
  "last_number" INTEGER NOT NULL,
  CONSTRAINT "pharmacy_sale_sequences_pkey" PRIMARY KEY ("sequence_date")
);

-- Tiền toa chỉ nằm trong tiền phải thu của phiếu khám với toa theo quy trình cũ; toa mới tính tiền ở phiếu bán thuốc.
CREATE OR REPLACE VIEW "visit_amounts" AS
SELECT v.id AS visit_id,
       v.service_fee AS service_fee,
       CASE WHEN rx.billed_with_visit THEN COALESCE(rx.total_amount, 0) ELSE 0 END AS prescription_amount,
       v.service_fee + CASE WHEN rx.billed_with_visit THEN COALESCE(rx.total_amount, 0) ELSE 0 END + COALESCE(pc.amount, 0) AS amount_due,
       COALESCE(pc.amount, 0) AS paraclinical_amount
FROM clinical_visits v
LEFT JOIN prescriptions rx ON rx.visit_id = v.id
LEFT JOIN (
  SELECT visit_id, SUM(price)::int AS amount FROM paraclinical_orders WHERE status <> 'CANCELLED' GROUP BY visit_id
) pc ON pc.visit_id = v.id;
