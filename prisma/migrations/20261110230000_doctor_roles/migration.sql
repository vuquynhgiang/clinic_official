-- AlterTable
ALTER TABLE "doctor_accounts"
    ADD COLUMN "roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "is_owner" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "roles_synced_at" TIMESTAMPTZ(6);

-- Mọi tài khoản đang dùng giữ nguyên toàn quyền như trước khi có phân quyền (RBAC spec, quyết định 2).
UPDATE "doctor_accounts" SET "is_owner" = true;
