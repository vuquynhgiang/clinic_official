import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { arriveAppointment } from "@/server/clinical/application/queue-service";
import { QueueDomainError } from "@/server/clinical/domain/queue-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { serializeTicket } from "../../../queue/serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Bệnh nhân đến theo lịch hẹn của hôm nay: lịch → ARRIVED, cấp số thứ tự và sinh lượt khám DRAFT trong một giao dịch.
 * Gọi lại với lịch đã ARRIVED (bấm hai lần, retry) trả đúng số cũ với 200, không cấp thêm.
 */
async function postHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    const result = await arriveAppointment(id, doctor.id, new PrismaQueueRepository(getPrismaClient()));
    return Response.json({ item: serializeTicket(result.ticket) }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof QueueDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_appointment_arrive_unhandled_error", error, "Không thể ghi nhận bệnh nhân đến.");
  }
}

export const POST = guardRoute("appointment.manage", postHandler);
