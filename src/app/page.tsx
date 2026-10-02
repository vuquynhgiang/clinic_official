import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { DashboardContent } from "@/app/dashboard-content";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicTodayDate } from "@/shared/clinic-date";
import { listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";

export default async function DashboardPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");

  const db = getPrismaClient();
  const [todayVisitCount, alerts, reminders] = await Promise.all([
    db.visit.count({ where: { visitDate: clinicTodayDate() } }),
    listInventoryAlerts(new PrismaInventoryAlertRepository(db), doctor.id),
    listRevisitReminders(new PrismaRevisitReminderRepository(db)),
  ]);

  return (
    <ClinicShell displayName={doctor.displayName}>
      <DashboardContent todayVisitCount={todayVisitCount} expiringMedicineCount={alerts.expiryAlerts.length} revisitReminderCount={reminders.total} />
    </ClinicShell>
  );
}
