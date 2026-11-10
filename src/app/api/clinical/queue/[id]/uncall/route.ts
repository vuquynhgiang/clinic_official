import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { uncallTicket } from "@/server/clinical/application/queue-service";
import { QueueDomainError } from "@/server/clinical/domain/queue-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { serializeTicket } from "../../serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Hoàn gọi số: đưa số đang khám về chờ khám (gọi nhầm hoặc bệnh nhân chưa vào). Chỉ khi phiếu còn nháp và chưa có chỉ định cận lâm sàng. */
async function postHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    return Response.json({ item: serializeTicket(await uncallTicket(id, doctor.id, new PrismaQueueRepository(getPrismaClient()))) });
  } catch (error) {
    if (error instanceof QueueDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_queue_uncall_unhandled_error", error, "Không thể xử lý phòng chờ.");
  }
}

export const POST = guardRoute("queue.manage", postHandler);
