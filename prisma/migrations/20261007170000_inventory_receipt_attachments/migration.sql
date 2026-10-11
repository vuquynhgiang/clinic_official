-- CreateTable
CREATE TABLE "inventory_receipt_attachments" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "thumbnail_key" VARCHAR(500),
    "file_name" VARCHAR(255) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_receipt_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_receipt_attachments_receipt_idx" ON "inventory_receipt_attachments"("receipt_id", "created_at");

-- AddForeignKey
ALTER TABLE "inventory_receipt_attachments" ADD CONSTRAINT "inventory_receipt_attachments_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "inventory_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
