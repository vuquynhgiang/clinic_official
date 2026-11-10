-- B2: tiền cận lâm sàng (chỉ định chưa hủy) vào tiền phải thu. Cột mới thêm ở cuối để CREATE OR REPLACE VIEW giữ nguyên các cột cũ.
-- Phía TypeScript tương ứng: visitAmountDue (src/shared/visit-amount.ts).
CREATE OR REPLACE VIEW "visit_amounts" AS
SELECT v.id AS visit_id,
       v.service_fee AS service_fee,
       COALESCE(rx.total_amount, 0) AS prescription_amount,
       v.service_fee + COALESCE(rx.total_amount, 0) + COALESCE(pc.amount, 0) AS amount_due,
       COALESCE(pc.amount, 0) AS paraclinical_amount
FROM clinical_visits v
LEFT JOIN prescriptions rx ON rx.visit_id = v.id
LEFT JOIN (
  SELECT visit_id, SUM(price)::int AS amount FROM paraclinical_orders WHERE status <> 'CANCELLED' GROUP BY visit_id
) pc ON pc.visit_id = v.id;
