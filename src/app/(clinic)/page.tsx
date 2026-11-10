import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AssistantWorkspace } from "./tro-ly-ai/assistant-workspace";
import { DashboardTasks, type DashboardTask } from "@/app/dashboard-content";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { FEATURE_FLAG_ASSISTANT, isFeatureEnabled } from "@/server/entitlement/feature-flags";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";

export const metadata: Metadata = { title: "Trợ lý AI" };

export default async function DashboardPage() {
  // Layout (clinic) đã redirect /login nếu chưa đăng nhập; gọi lại ở đây (dedupe qua
  // React cache()) chỉ để lấy doctor.id cho query bên dưới.
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

  // Gói không có Trợ lý AI (chat, nút nổi và API trợ lý bị chặn ở layout và proxy): trang chủ là dashboard của Báo cáo.
  if (!isFeatureEnabled(await getEntitlementState(), FEATURE_FLAG_ASSISTANT)) redirect("/reports?tab=overview");

  const db = getPrismaClient();
  const [alerts, reminders] = await Promise.all([
    listInventoryAlerts(new PrismaInventoryAlertRepository(db), doctor.id),
    listRevisitReminders(new PrismaRevisitReminderRepository(db)),
  ]);

  const urgentExpiryAlerts = alerts.expiryAlerts.filter((item) => item.severity === "EXPIRED" || item.severity === "TODAY");
  const tasks: DashboardTask[] = [
    ...reminders.overdue.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} quá hạn tái khám ${item.overdueDays} ngày`, href: `/visits?visitId=${item.visitId}`, tag: "Tái khám", tagColor: "error" as const })),
    ...reminders.dueToday.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} cần nhắc tái khám hôm nay`, href: `/visits?visitId=${item.visitId}`, tag: "Tái khám", tagColor: "processing" as const })),
    ...urgentExpiryAlerts.map((item) => ({ key: `expiry-${item.id}`, label: `${item.medicineName} (lô ${item.lotNumber}) ${item.severity === "EXPIRED" ? "đã quá hạn" : "hết hạn hôm nay"}`, href: "/reports?template=stock-expiring", tag: "Hạn dùng", tagColor: "error" as const })),
  ];

  return <AssistantWorkspace chatEnabled={process.env.ASSISTANT_ENABLED === "true"} taskCount={tasks.length} tasksPanel={<DashboardTasks tasks={tasks} />} />;
}
