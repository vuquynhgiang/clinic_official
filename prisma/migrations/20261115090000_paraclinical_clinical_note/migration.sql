-- Ghi chú / lý do chỉ định do bác sĩ nhập; là phần lâm sàng duy nhất kỹ thuật viên thấy (không xem được chẩn đoán).
ALTER TABLE "paraclinical_orders" ADD COLUMN "clinical_note" VARCHAR(500);
