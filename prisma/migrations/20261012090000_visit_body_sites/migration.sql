-- CreateEnum
CREATE TYPE "BodySide" AS ENUM ('LEFT', 'RIGHT', 'NONE');

-- CreateTable
CREATE TABLE "visit_body_sites" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "region_code" VARCHAR(40) NOT NULL,
    "side" "BodySide" NOT NULL DEFAULT 'NONE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_body_sites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "visit_body_sites_visit_region_side_key" ON "visit_body_sites"("visit_id", "region_code", "side");

-- CreateIndex
CREATE INDEX "visit_body_sites_region_side_idx" ON "visit_body_sites"("region_code", "side");

-- AddForeignKey
ALTER TABLE "visit_body_sites" ADD CONSTRAINT "visit_body_sites_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
