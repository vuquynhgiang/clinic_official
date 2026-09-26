CREATE TABLE "medicine_images" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "medicine_id" UUID NOT NULL,
  "storage_key" VARCHAR(500) NOT NULL,
  "content_type" VARCHAR(100) NOT NULL,
  "size" INTEGER NOT NULL,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medicine_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medicine_images_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "medicine_images_medicine_id_created_at_idx" ON "medicine_images"("medicine_id", "created_at");
