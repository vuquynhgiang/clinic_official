import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { parseParaclinicalId, parseResultInput, ParaclinicalDomainError } from "@/server/clinical/domain/paraclinical-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
import { paraclinicalGate, serializeOrder } from "../../../../../paraclinical/gate";

export const runtime = "nodejs";

/** Ghi hoặc sửa kết quả (văn bản) khi lượt khám còn nháp. Body { resultText }. Chưa bắt đầu thì tự ghi mốc bắt đầu. */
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
    return Response.json({ item: serializeOrder(await repository.saveResult(visitId, orderId, doctor.id, (parseResultInput(await request.json().catch(() => null))).resultText)) });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_order_result_unhandled_error", error, "Không thể cập nhật chỉ định cận lâm sàng.");
  }
}

export const POST = guardRoute("paraclinical.perform", postHandler);
