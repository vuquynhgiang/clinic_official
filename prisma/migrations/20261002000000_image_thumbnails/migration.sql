-- Add optional thumbnail storage keys so list/gallery views can load a small
-- generated copy instead of the original upload.

ALTER TABLE "medicines" ADD COLUMN "image_thumbnail_key" VARCHAR(500);
ALTER TABLE "medicine_images" ADD COLUMN "thumbnail_key" VARCHAR(500);
ALTER TABLE "visit_attachments" ADD COLUMN "thumbnail_key" VARCHAR(500);
