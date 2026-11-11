-- Logo phòng khám trên phiếu in.
ALTER TABLE "print_identity" ADD COLUMN "logo_key" VARCHAR(500), ADD COLUMN "logo_content_type" VARCHAR(100);

-- Mẫu in theo loại phiếu; chưa có dòng thì dùng mặc định trong mã.
CREATE TABLE "print_templates" (
    "doc_type" VARCHAR(30) NOT NULL,
    "config" JSONB NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "print_templates_pkey" PRIMARY KEY ("doc_type")
);
