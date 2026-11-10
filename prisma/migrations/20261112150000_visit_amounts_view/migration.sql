-- Nguồn duy nhất cho "tiền phải thu" của một lượt khám ở phía SQL (báo cáo, công nợ). Phía TypeScript dùng `visitAmountDue` (src/shared/visit-amount.ts);
-- hai bên được đối chiếu bằng test. Khi thêm khoản phải thu mới (vd. cận lâm sàng) chỉ sửa view này và hàm đó.
-- Toa đã loại dòng mua ngoài (prescriptions.total_amount do backend cập nhật khi sửa dòng toa).
CREATE VIEW "visit_amounts" AS
SELECT v.id AS visit_id,
       v.service_fee AS service_fee,
       COALESCE(rx.total_amount, 0) AS prescription_amount,
       v.service_fee + COALESCE(rx.total_amount, 0) AS amount_due
FROM clinical_visits v
LEFT JOIN prescriptions rx ON rx.visit_id = v.id;
