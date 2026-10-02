ALTER TABLE "clinical_visits" ADD COLUMN "revisit_date" DATE;
CREATE INDEX "clinical_visits_revisit_date_idx" ON "clinical_visits"("revisit_date");
