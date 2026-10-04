import type { Metadata } from "next";
import { DashboardContent, type DashboardTask } from "@/app/dashboard-content";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicTodayDate } from "@/shared/clinic-date";
import { listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  // Layout (clinic) đã redirect /login nếu chưa đăng nhập; gọi lại ở đây (dedupe qua
  // React cache()) chỉ để lấy doctor.id cho query bên dưới.
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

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

  const urgentExpiryAlerts = alerts.expiryAlerts.filter((item) => item.severity === "EXPIRED" || item.severity === "TODAY");
  const tasks: DashboardTask[] = [
    ...reminders.overdue.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} quá hạn tái khám ${item.overdueDays} ngày`, href: `/visits?visitId=${item.visitId}`, tag: "Tái khám", tagColor: "error" as const })),
    ...reminders.dueToday.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} cần nhắc tái khám hôm nay`, href: `/visits?visitId=${item.visitId}`, tag: "Tái khám", tagColor: "processing" as const })),
    ...urgentExpiryAlerts.map((item) => ({ key: `expiry-${item.id}`, label: `${item.medicineName} (lô ${item.lotNumber}) ${item.severity === "EXPIRED" ? "đã quá hạn" : "hết hạn hôm nay"}`, href: "/inventory/alerts", tag: "Hạn dùng", tagColor: "error" as const })),
  ];

  return <DashboardContent todayVisitCount={todayVisits.length} expiringMedicineCount={alerts.expiryAlerts.length} revisitReminderCount={reminders.total} todayRevenue={todayRevenue} tasks={tasks} />;
}
