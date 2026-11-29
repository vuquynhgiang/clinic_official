-- Hủy phiếu bán thuốc idempotent: lưu khóa của lần hủy. Gửi lại cùng khóa + cùng lý do (vd mất phản hồi rồi bấm lại) trả kết quả hủy cũ
-- thay vì báo "đã hủy trước đó".
ALTER TABLE "pharmacy_sales" ADD COLUMN "void_idempotency_key" VARCHAR(100);
