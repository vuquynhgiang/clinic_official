import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { markAppointmentNoShow } from "@/server/clinical/application/queue-service";
import { QueueDomainError } from "@/server/clinical/domain/queue-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Đánh dấu bệnh nhân vắng mặt (lịch BOOKED → NO_SHOW). */
async function postHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    await markAppointmentNoShow(id, doctor.id, new PrismaQueueRepository(getPrismaClient()));
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof QueueDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_appointment_no_show_unhandled_error", error, "Không thể đánh dấu vắng.");
  }
}

export const POST = guardRoute("appointment.manage", postHandler);
