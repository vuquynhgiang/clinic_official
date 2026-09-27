-- Unique index cũ coi các dòng "expired_date IS NULL" là khác nhau (semantics NULL mặc định
-- của Postgres), nên vẫn cho tạo trùng (medicine_id, lot_number) khi lô chưa có hạn dùng.
-- NULLS NOT DISTINCT buộc Postgres coi các NULL bằng nhau trong index này, chặn trùng lô thật sự.
DROP INDEX "lots_medicine_id_lot_number_expired_date_key";

CREATE UNIQUE INDEX "lots_medicine_id_lot_number_expired_date_key"
  ON "lots"("medicine_id", "lot_number", "expired_date") NULLS NOT DISTINCT;
