CREATE TABLE "visit_attachments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "visit_id" UUID NOT NULL,
  "storage_key" VARCHAR(500) NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "content_type" VARCHAR(100) NOT NULL,
  "size" INTEGER NOT NULL,
  "uploaded_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "visit_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "visit_attachments_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "visit_attachments_visit_idx" ON "visit_attachments"("visit_id", "created_at");
