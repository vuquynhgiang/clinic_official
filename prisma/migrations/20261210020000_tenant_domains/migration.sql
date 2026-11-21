-- Tên miền của từng tenant (bảng dùng chung, không tenant_id, không RLS): proxy tra host -> tenant trước khi biết tenant.
-- Cột chủ sở hữu cố ý KHÔNG tên "tenant_id" (tên đó dành cho bảng của tenant có RLS). Mỗi tên miền thuộc đúng một tenant; một tenant có thể có nhiều tên miền (subdomain mặc định + tên miền riêng).
CREATE TABLE "tenant_domains" (
    "host" TEXT NOT NULL,
    "owner_tenant_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_domains_pkey" PRIMARY KEY ("host"),
    CONSTRAINT "tenant_domains_host_lowercase" CHECK ("host" = lower("host")),
    CONSTRAINT "tenant_domains_owner_tenant_id_fkey" FOREIGN KEY ("owner_tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "tenant_domains_owner_tenant_id_idx" ON "tenant_domains"("owner_tenant_id");
