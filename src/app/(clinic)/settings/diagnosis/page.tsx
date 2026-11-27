import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getIcd10Summary, listTreatmentForms } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { DiagnosisCatalogView } from "./diagnosis-catalog-view";

export const metadata: Metadata = { title: "Chẩn đoán và hình thức điều trị" };

export default async function DiagnosisCatalogPage() {
  if (!await requirePagePermission("catalog.view")) return null;
  const prisma = getPrismaClient();
  const [forms, summary] = await Promise.all([listTreatmentForms(prisma, { includeInactive: true }), getIcd10Summary(prisma)]);
  return <DiagnosisCatalogView initialForms={forms} initialSummary={summary} platformManaged={process.env.TENANCY_MODE === "shared"} />;
}
