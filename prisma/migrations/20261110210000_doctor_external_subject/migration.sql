-- AlterTable
ALTER TABLE "doctor_accounts" ADD COLUMN "external_subject" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "doctor_accounts_external_subject_key" ON "doctor_accounts"("external_subject");
