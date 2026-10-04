import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";
import { RemindersManagement } from "./reminders-management";

export const metadata: Metadata = { title: "Nhắc hẹn" };

export default async function RemindersPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  let initial: Awaited<ReturnType<typeof listRevisitReminders>> | null = null;
  let initialError = "";
  try { initial = await listRevisitReminders(new PrismaRevisitReminderRepository(getPrismaClient())); } catch { initialError = "Không thể tải danh sách nhắc lịch tái khám. Bạn có thể thử lại."; }
  return <ClinicShell displayName={doctor.displayName}><RemindersManagement initial={initial} initialError={initialError} /></ClinicShell>;
}
