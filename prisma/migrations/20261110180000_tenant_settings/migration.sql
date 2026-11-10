-- CreateTable
CREATE TABLE "tenant_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "business_name" VARCHAR(200),
    "workflow_preset" VARCHAR(10) NOT NULL DEFAULT 'EXPRESS',
    "workflow_express" BOOLEAN NOT NULL DEFAULT true,
    "stages" JSONB NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("id"),
    -- Chỉ một dòng cấu hình cho cả phòng khám (mỗi tenant một database).
    CONSTRAINT "tenant_settings_singleton_check" CHECK ("id" = 1)
);
