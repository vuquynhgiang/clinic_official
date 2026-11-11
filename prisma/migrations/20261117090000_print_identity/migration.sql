-- Nhận diện phòng khám dùng chung cho mọi phiếu in (tên in, khẩu hiệu, giờ làm, địa chỉ, SĐT, nơi ký). Một dòng duy nhất; để trống thì phiếu in rơi về tên doanh nghiệp.
CREATE TABLE "print_identity" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "display_name" VARCHAR(200),
    "tagline" VARCHAR(300),
    "working_hours" VARCHAR(300),
    "address" VARCHAR(300),
    "contact" VARCHAR(300),
    "sign_place" VARCHAR(100),
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "print_identity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "print_identity_singleton" CHECK ("id" = 1)
);
