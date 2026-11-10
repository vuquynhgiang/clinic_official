import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { addWalkIn, listQueue } from "@/server/clinical/application/queue-service";
import { QueueDomainError } from "@/server/clinical/domain/queue-command";
import { clinicTodayDate } from "@/shared/clinic-date";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { isCashierStageActive } from "@/server/settings/application/settings-service";
import { serializeTicket } from "./serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof QueueDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_queue_api_unhandled_error", error, "Không thể xử lý phòng chờ.");
}

/** Phòng chờ của ngày `date` (YYYY-MM-DD); mặc định hôm nay theo giờ phòng khám do backend xác định. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const prisma = getPrismaClient();
    const cashierEnabled = await isCashierStageActive(prisma);
    const items = await listQueue(params, clinicTodayDate(), new PrismaQueueRepository(prisma), { cashierEnabled });
    return Response.json({ items: items.map(serializeTicket), cashierEnabled });
  } catch (error) { return errorResponse(error); }
}

/** Lấy số cho bệnh nhân vãng lai (không hẹn). Header Idempotency-Key bắt buộc; đồng thời sinh lượt khám DRAFT. */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await addWalkIn(input, doctor.id, new PrismaQueueRepository(getPrismaClient()), { idempotencyKey: request.headers.get("idempotency-key") });
    return Response.json({ item: serializeTicket(result.ticket) }, { status: result.replayed ? 200 : 201 });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("queue.view", getHandler);
export const POST = guardRoute("queue.manage", postHandler);
