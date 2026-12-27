import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listRevisitReminders } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";
import { RevisitReminderDomainError } from "@/server/reminders/domain/revisit-reminder-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await listRevisitReminders(new PrismaRevisitReminderRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) {
    if (error instanceof RevisitReminderDomainError) return domainErrorResponse(error);
    return internalErrorResponse("reminders_revisits_unhandled_error", error, "Không thể tải danh sách nhắc lịch tái khám.");
  }
}

/** D63: lễ tân (appointment.manage) cũng xem được để gọi nhắc, đặt lịch; dữ liệu chỉ gồm bệnh nhân, số điện thoại và ngày. */
export const GET = guardRoute(["visit.view", "appointment.manage"], getHandler, { any: true });
