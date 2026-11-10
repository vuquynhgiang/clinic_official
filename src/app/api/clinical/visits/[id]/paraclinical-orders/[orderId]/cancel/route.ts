import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { parseParaclinicalId, parseCancelInput, ParaclinicalDomainError } from "@/server/clinical/domain/paraclinical-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
import { paraclinicalGate, serializeOrder } from "../../../../../paraclinical/gate";

export const runtime = "nodejs";

/** Hủy chỉ định chưa có kết quả kèm lý do. Body { reason }. Hủy rồi thì trả nguyên. */
async function postHandler(request: Request, context: { params: Promise<{ id: string; orderId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const denied = await paraclinicalGate();
    if (denied) return denied;
    const params = await context.params;
    const visitId = parseParaclinicalId(params.id);
    const orderId = parseParaclinicalId(params.orderId);
    const repository = new PrismaParaclinicalRepository(getPrismaClient());
    return Response.json({ item: serializeOrder(await repository.cancel(visitId, orderId, doctor.id, (parseCancelInput(await request.json().catch(() => null))).reason)) });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_order_cancel_unhandled_error", error, "Không thể cập nhật chỉ định cận lâm sàng.");
  }
}

export const POST = guardRoute("paraclinical.order", postHandler);
