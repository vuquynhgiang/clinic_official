-- Mô tả mẫu của dịch vụ (vd siêu âm bụng tổng quát: gan, túi mật, lách...) làm mặc định cho "Mô tả tổn thương" khi ghi kết quả.
ALTER TABLE "paraclinical_services" ADD COLUMN "description" TEXT;
-- Kết quả gồm hai phần: mô tả tổn thương (cột mới) và kết luận (cột result_text sẵn có).
ALTER TABLE "paraclinical_orders" ADD COLUMN "result_description" TEXT;
