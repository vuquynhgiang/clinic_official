-- Bản sao CHỈ ĐỌC của danh mục thuốc dùng chung (bản gốc ở Ecosystem, dữ liệu công bố của Cục Quản lý Dược).
-- Thiết kế: _bmad-output/planning-artifacts/danh-muc-thuoc-dung-chung-thiet-ke.md (bước 3).
-- Bảng DÙNG CHUNG (không tenant_id): chỉ tiến trình đồng bộ chạy quyền quản trị được ghi (scripts/tenancy/national-drugs-sync.mjs);
-- ở database dùng chung, vai trò ứng dụng chỉ được đọc (prisma/tenancy/enable-rls.sql).
CREATE TABLE "national_drugs" (
    "id" UUID NOT NULL,
    "national_code" VARCHAR(30) NOT NULL,
    "registration_number" VARCHAR(30),
    "previous_registration_number" VARCHAR(30),
    "name" VARCHAR(500) NOT NULL,
    "active_ingredient" TEXT,
    "strength" VARCHAR(200),
    "dosage_form" VARCHAR(200),
    "packaging" TEXT,
    "standard" VARCHAR(200),
    "shelf_life" VARCHAR(100),
    "registrant_company" TEXT,
    "registrant_country" VARCHAR(100),
    "manufacturer_company" TEXT,
    "manufacturer_country" VARCHAR(100),
    "decision_number" VARCHAR(60),
    "issued_on" DATE,
    "expires_on" DATE,
    "withdrawn" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "national_drugs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "national_drugs_national_code_key" ON "national_drugs"("national_code");
CREATE INDEX "national_drugs_registration_number_idx" ON "national_drugs"("registration_number");
CREATE INDEX "national_drugs_name_idx" ON "national_drugs"(lower("name"));

-- Con trỏ đồng bộ (một dòng).
CREATE TABLE "national_drug_sync_state" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "cursor" VARCHAR(100),
    "last_run_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(500),
    CONSTRAINT "national_drug_sync_state_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "national_drug_sync_state_single" CHECK ("id" = 1)
);

-- Thuốc của phòng khám liên kết tới danh mục chuẩn (không khóa ngoại cứng: bản sao có thể được nạp lại).
-- Thông tin tham khảo (công ty, quy cách...) đọc qua liên kết, không chép vào medicines.
ALTER TABLE "medicines" ADD COLUMN "national_drug_id" UUID;
CREATE INDEX "medicines_national_drug_id_idx" ON "medicines"("national_drug_id");
