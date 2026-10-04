import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { AlertsManagement } from "./alerts-management";

export const metadata: Metadata = { title: "Cảnh báo hạn dùng" };

export default async function InventoryAlertsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  let initial: Awaited<ReturnType<typeof listInventoryAlerts>> | null = null;
  let initialError = "";
  try { initial = await listInventoryAlerts(new PrismaInventoryAlertRepository(getPrismaClient()), doctor.id); } catch { initialError = "Không thể tải cảnh báo tồn kho. Bạn có thể thử lại."; }
  return <ClinicShell displayName={doctor.displayName}><AlertsManagement initial={initial ? { ...initial, generatedAt: initial.generatedAt.toISOString() } : null} initialError={initialError} /></ClinicShell>;
}
