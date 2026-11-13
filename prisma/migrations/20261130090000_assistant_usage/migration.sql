-- Lượng token Trợ lý AI đã dùng theo tài khoản; credit còn lại trong tháng suy ra từ bảng này.
CREATE TABLE "assistant_usages" (
  "id" UUID NOT NULL, "doctor_id" UUID NOT NULL, "conversation_id" UUID, "provider" VARCHAR(30) NOT NULL,
  "input_tokens" INTEGER NOT NULL, "output_tokens" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assistant_usages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assistant_usages_tokens_check" CHECK ("input_tokens" >= 0 AND "output_tokens" >= 0)
);
CREATE INDEX "assistant_usages_doctor_created_idx" ON "assistant_usages"("doctor_id", "created_at");
ALTER TABLE "assistant_usages" ADD CONSTRAINT "assistant_usages_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
