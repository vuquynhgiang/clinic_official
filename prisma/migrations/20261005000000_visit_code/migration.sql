ALTER TABLE "clinical_visits" ADD COLUMN "visit_code" VARCHAR(20);
CREATE UNIQUE INDEX "clinical_visits_visit_code_key" ON "clinical_visits"("visit_code");
