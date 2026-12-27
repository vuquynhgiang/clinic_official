import { getRoleOverrides } from "@/server/authz/role-overrides";
import { visitLinkFrom } from "@/shared/visit-back";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { effectivePermissions, rbacMode } from "@/server/authz/authorize";
import type { Permission } from "@/server/authz/permissions";
import { firstAllowedPath } from "@/shared/navigation";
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
import { tenantEnv } from "@/server/tenancy/tenant-config";

export const metadata: Metadata = { title: "Trợ lý AI" };

export default async function DashboardPage() {
  // Layout (clinic) đã redirect /login nếu chưa đăng nhập; gọi lại ở đây (dedupe qua
  // React cache()) chỉ để lấy doctor.id cho query bên dưới.
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

  const entitlementState = await getEntitlementState();
  const enforced = rbacMode() === "enforce";
  const effective = new Set<string>(enforced ? effectivePermissions(doctor, entitlementState, await getRoleOverrides()) : []);
  const can = (permission: Permission) => !enforced || effective.has(permission);
  // Không có Trợ lý AI (gói tắt cờ hoặc vai trò không có assistant.use): trang chủ là dashboard của Báo cáo, hoặc trang đầu tiên người dùng vào được.
  if (!isFeatureEnabled(entitlementState, FEATURE_FLAG_ASSISTANT) || !can("assistant.use")) redirect(can("report.view") ? "/reports?tab=overview" : firstAllowedPath(can));

  const db = getPrismaClient();
  // Việc cần làm chỉ lấy dữ liệu mà người dùng được xem: tái khám cần visit.view hoặc appointment.manage (D63), hạn dùng lô cần stock.view.
  const [alerts, reminders] = await Promise.all([
    can("stock.view") ? listInventoryAlerts(new PrismaInventoryAlertRepository(db), doctor.id) : Promise.resolve({ expiryAlerts: [] as Array<{ id: string; medicineName: string; lotNumber: string; severity: string }> }),
    can("visit.view") || can("appointment.manage") ? listRevisitReminders(new PrismaRevisitReminderRepository(db)) : Promise.resolve({ overdue: [], dueToday: [] }),
  ]);

  const urgentExpiryAlerts = alerts.expiryAlerts.filter((item) => item.severity === "EXPIRED" || item.severity === "TODAY");
  const tasks: DashboardTask[] = [
    ...reminders.overdue.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} quá hạn tái khám ${item.overdueDays} ngày`, href: can("visit.view") ? visitLinkFrom(item.visitId, "/") : "/appointments", tag: "Tái khám", tagColor: "error" as const })),
    ...reminders.dueToday.map((item) => ({ key: `revisit-${item.visitId}`, label: `${item.patientName} cần nhắc tái khám hôm nay`, href: can("visit.view") ? visitLinkFrom(item.visitId, "/") : "/appointments", tag: "Tái khám", tagColor: "processing" as const })),
    ...urgentExpiryAlerts.map((item) => ({ key: `expiry-${item.id}`, label: `${item.medicineName} (lô ${item.lotNumber}) ${item.severity === "EXPIRED" ? "đã quá hạn" : "hết hạn hôm nay"}`, href: "/reports?template=stock-expiring", tag: "Hạn dùng", tagColor: "error" as const })),
  ];

  return <AssistantWorkspace chatEnabled={tenantEnv().ASSISTANT_ENABLED === "true"} taskCount={tasks.length} tasksPanel={<DashboardTasks tasks={tasks} />} />;
}
