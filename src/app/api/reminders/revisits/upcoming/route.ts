import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listUpcomingRevisits } from "@/server/reminders/application/revisit-reminder-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";
import { RevisitReminderDomainError } from "@/server/reminders/domain/revisit-reminder-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Lịch tái khám ghi trên phiếu khám sắp tới (mặc định 30 ngày, `days` ≤ 90, tính từ hôm nay theo giờ phòng khám), chưa có lịch hẹn thay thế. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const days = new URL(request.url).searchParams.get("days") ?? undefined;
    return Response.json(await listUpcomingRevisits(new PrismaRevisitReminderRepository(getPrismaClient()), { days }));
  } catch (error) {
    if (error instanceof RevisitReminderDomainError) return domainErrorResponse(error);
    return internalErrorResponse("reminders_upcoming_revisits_unhandled_error", error, "Không thể tải lịch tái khám sắp tới.");
  }
}

/** D63: lễ tân (appointment.manage) cũng xem được để gọi nhắc, đặt lịch; dữ liệu chỉ gồm bệnh nhân, số điện thoại và ngày. */
export const GET = guardRoute(["visit.view", "appointment.manage"], getHandler, { any: true });
