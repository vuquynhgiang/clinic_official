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

export const GET = guardRoute("visit.view", getHandler);
