import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";
import { RemindersManagement } from "./reminders-management";

export const metadata: Metadata = { title: "Nhắc hẹn" };

export default async function RemindersPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  let initial: Awaited<ReturnType<typeof listRevisitReminders>> | null = null;
  let initialError = "";
  try { initial = await listRevisitReminders(new PrismaRevisitReminderRepository(getPrismaClient())); } catch { initialError = "Không thể tải danh sách nhắc lịch tái khám. Bạn có thể thử lại."; }
  return <RemindersManagement initial={initial} initialError={initialError} />;
}
