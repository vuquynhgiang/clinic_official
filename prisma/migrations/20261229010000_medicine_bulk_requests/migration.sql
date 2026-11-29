-- Lưu hàng loạt thuốc từ danh mục quốc gia (POST /api/medicines/bulk): khóa idempotency + hash nội dung, để gửi lại cùng yêu cầu
-- (bấm Lưu hai lần, mạng chập chờn) trả đúng các thuốc đã tạo thay vì tạo trùng.
CREATE TABLE "medicine_bulk_requests" (
  "idempotency_key" VARCHAR(100) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "medicine_ids" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medicine_bulk_requests_pkey" PRIMARY KEY ("idempotency_key")
);
SELECT tenancy_adopt_table('medicine_bulk_requests');
