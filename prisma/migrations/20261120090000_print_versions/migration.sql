-- Lịch sử phiên bản mẫu in và nhận diện phòng khám: phiếu đã phát hành in lại theo phiên bản có hiệu lực lúc phát hành, đổi mẫu sau đó không làm phiếu cũ in khác.
CREATE TABLE "print_template_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "doc_type" VARCHAR(30) NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "print_template_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "print_template_versions_doc_version_key" ON "print_template_versions"("doc_type", "version");
CREATE INDEX "print_template_versions_doc_created_idx" ON "print_template_versions"("doc_type", "created_at");

CREATE TABLE "print_identity_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "version" INTEGER NOT NULL,
    "display_name" VARCHAR(200),
    "tagline" VARCHAR(300),
    "working_hours" VARCHAR(300),
    "address" VARCHAR(300),
    "contact" VARCHAR(300),
    "sign_place" VARCHAR(100),
    "logo_key" VARCHAR(500),
    "logo_content_type" VARCHAR(100),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "print_identity_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "print_identity_versions_version_key" ON "print_identity_versions"("version");
CREATE INDEX "print_identity_versions_created_idx" ON "print_identity_versions"("created_at");

-- Cấu hình đang có trước khi có lịch sử trở thành phiên bản 1, áp cho mọi phiếu đã phát hành từ trước.
INSERT INTO "print_template_versions" ("doc_type", "version", "config", "created_at")
SELECT "doc_type", 1, "config", TIMESTAMPTZ '1970-01-01 00:00:00+00' FROM "print_templates";
INSERT INTO "print_identity_versions" ("version", "display_name", "tagline", "working_hours", "address", "contact", "sign_place", "logo_key", "logo_content_type", "created_at")
SELECT 1, "display_name", "tagline", "working_hours", "address", "contact", "sign_place", "logo_key", "logo_content_type", TIMESTAMPTZ '1970-01-01 00:00:00+00' FROM "print_identity";
