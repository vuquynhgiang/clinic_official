-- Bảng tenant dùng chung (KHÔNG có tenant_id, không RLS): cấu hình theo tenant chuyển từ biến môi trường vào dữ liệu.
-- Chỉ dùng ở database dùng chung nhiều tenant (TENANCY_MODE=shared); database riêng của một tenant vẫn đọc biến môi trường.
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    -- Khóa dịch vụ Ecosystem của tenant, mã hóa AES-256-GCM bằng TENANT_CONFIG_KEY (định dạng v1:iv:tag:ciphertext).
    "ecosystem_service_key_enc" TEXT,
    "patient_api_url" TEXT,
    "assistant_enabled" BOOLEAN,
    "storage_prefix" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenants_storage_prefix_key" UNIQUE ("storage_prefix")
);
