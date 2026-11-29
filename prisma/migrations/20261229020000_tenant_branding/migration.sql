-- Nhận diện thương hiệu theo phòng khám: logo (thanh bên, avatar Trợ lý) và màu chủ đạo. Mỗi tenant một dòng (id = 1); trống = mặc định TH Clinic.
CREATE TABLE "tenant_branding" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "logo_key" VARCHAR(500),
  "logo_content_type" VARCHAR(100),
  "color" VARCHAR(7),
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_branding_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_branding_single_row" CHECK ("id" = 1),
  CONSTRAINT "tenant_branding_color_hex" CHECK ("color" IS NULL OR "color" ~ '^#[0-9a-f]{6}$')
);
SELECT tenancy_adopt_table('tenant_branding');
