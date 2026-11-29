-- Idempotency đầy đủ cho bán thuốc tại quầy dược: khóa + hash nội dung (dòng, số lượng, phân bổ lô, hình thức thanh toán).
-- Gửi lại cùng khóa mà khác nội dung thì từ chối thay vì trả phiếu cũ như thể đã ghi nội dung mới. Phiếu cũ (NULL) không so hash.
ALTER TABLE "pharmacy_sales" ADD COLUMN "request_hash" CHAR(64);
