-- CreateTable
CREATE TABLE "role_permission_overrides" (
    "role" VARCHAR(30) NOT NULL,
    "permissions" TEXT[],
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "role_permission_overrides_pkey" PRIMARY KEY ("role")
);
