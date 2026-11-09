-- CreateTable
CREATE TABLE "report_pins" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "ref" VARCHAR(60) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_pins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_pins_user_ref_key" ON "report_pins"("user_id", "ref");

-- CreateIndex
CREATE INDEX "report_pins_ref_idx" ON "report_pins"("ref");
