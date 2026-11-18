import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { patientApiClientFromEnv } from "@/server/patient-app/patient-api-client";
import { getPatientAppStatus } from "@/server/patient-app/sync-service";
import { PatientAppView } from "./patient-app-view";

export const metadata: Metadata = { title: "App bệnh nhân" };

export default async function PatientAppPage() {
  const doctor = await requirePagePermission("org.view");
  if (!doctor) return null;
  const status = await getPatientAppStatus(getPrismaClient());
  return <PatientAppView initial={{ configured: patientApiClientFromEnv() !== null, ...status }} />;
}
