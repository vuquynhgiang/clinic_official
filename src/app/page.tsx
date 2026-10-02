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
  const today = clinicTodayDate();
  const [todayVisits, alerts, reminders] = await Promise.all([
    db.visit.findMany({ where: { visitDate: today }, select: { serviceFee: true, prescription: { select: { totalAmount: true } } } }),
    listInventoryAlerts(new PrismaInventoryAlertRepository(db), doctor.id),
    listRevisitReminders(new PrismaRevisitReminderRepository(db)),
  ]);
  // "Doanh thu hôm nay" tạm tính trên mọi lượt khám trong ngày (Visit.status luôn là DRAFT ở
  // trạng thái hiện tại — Story 3.5 chưa triển khai chốt/hủy phiếu), không lọc theo status.
  const todayRevenue = todayVisits.reduce((total, visit) => total + visit.serviceFee + (visit.prescription?.totalAmount ?? 0), 0);

  return (
    <ClinicShell displayName={doctor.displayName}>
      <DashboardContent todayVisitCount={todayVisits.length} expiringMedicineCount={alerts.expiryAlerts.length} revisitReminderCount={reminders.total} todayRevenue={todayRevenue} />
    </ClinicShell>
  );
}
