import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { reorderQueue } from "@/server/clinical/application/queue-service";
import { QueueDomainError } from "@/server/clinical/domain/queue-command";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isCashierStageActive, isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Lưu thứ tự kéo thả của một cột phòng chờ. Body { status: WAITING | IN_PROGRESS | IN_PARACLINICAL | AWAITING_PAYMENT, ids: [...] } theo thứ tự mới.
 * Đặt thứ tự tuyệt đối nên gọi lại cùng nội dung không đổi gì thêm (idempotent). Không đổi số thứ tự của bệnh nhân.
 */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const prisma = getPrismaClient();
    await reorderQueue(input, new PrismaQueueRepository(prisma), { cashier: await isCashierStageActive(prisma), paraclinical: await isParaclinicalStageActive(prisma, await getEntitlementState()) });
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof QueueDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_queue_reorder_unhandled_error", error, "Không thể lưu thứ tự phòng chờ.");
  }
}

export const POST = guardRoute("queue.manage", postHandler);
