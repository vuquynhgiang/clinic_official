import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getVisitPaymentInfo } from "@/server/clinical/application/payment-info";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isPrepayActive } from "@/server/settings/application/settings-service";
import { PrismaPaymentRepository } from "@/server/clinical/adapters/prisma-payment-repository";
import { parseCollectInput, parsePaymentKey, parsePaymentVisitId, PaymentDomainError } from "@/server/clinical/domain/payment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Thu tiền tại quầy thu ngân. Body { method, amount?, leaveDebt?, note? }: bỏ `amount` thì thu đủ phần còn phải thu (backend tính); thu thấp hơn ở lần đầu
 * cần `leaveDebt: true`; 0 đồng là ghi nợ toàn bộ (cần `leaveDebt` và `note`, không có `method`). Bắt buộc header Idempotency-Key.
 */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const visitId = parsePaymentVisitId((await context.params).id);
    const key = parsePaymentKey(request.headers.get("idempotency-key"));
    const input = parseCollectInput(await request.json().catch(() => ({})));
    const prisma = getPrismaClient();
    const result = await new PrismaPaymentRepository(prisma).collect(visitId, doctor.id, key, input, { prepayActive: await isPrepayActive(prisma, await getEntitlementState()) });
    return Response.json({ item: { ...result.payment, paidAt: result.payment.paidAt.toISOString(), voidedAt: null }, summary: result.summary }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof PaymentDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_payment_collect_unhandled_error", error, "Không thể thu tiền.");
  }
}

/** Các khoản thu đang hiệu lực của lượt khám kèm phải thu, đã thu, còn nợ. */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return Response.json(await getVisitPaymentInfo(getPrismaClient(), parsePaymentVisitId((await context.params).id))); }
  catch (error) {
    if (error instanceof PaymentDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_payment_info_unhandled_error", error, "Không thể tải khoản thu.");
  }
}

export const GET = guardRoute(["payment.collect", "payment.void"], getHandler, { any: true });
export const POST = guardRoute("payment.collect", postHandler);
