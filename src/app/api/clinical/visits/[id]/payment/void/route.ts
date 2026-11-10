import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPaymentRepository } from "@/server/clinical/adapters/prisma-payment-repository";
import { parsePaymentKey, parsePaymentVisitId, parseVoidInput, PaymentDomainError } from "@/server/clinical/domain/payment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Hủy một khoản thu đang hiệu lực (để mở lại hoặc hủy phiếu, hoặc thu lại). Body { reason, paymentId? }: lượt khám có nhiều khoản thu phải chỉ rõ `paymentId`. Header Idempotency-Key bắt buộc. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const visitId = parsePaymentVisitId((await context.params).id);
    const key = parsePaymentKey(request.headers.get("idempotency-key"));
    const { reason, paymentId } = parseVoidInput(await request.json().catch(() => ({})));
    const { payment, summary } = await new PrismaPaymentRepository(getPrismaClient()).voidPayment(visitId, doctor.id, key, reason, paymentId);
    return Response.json({ item: { ...payment, paidAt: payment.paidAt.toISOString(), voidedAt: payment.voidedAt?.toISOString() ?? null }, summary });
  } catch (error) {
    if (error instanceof PaymentDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_payment_void_unhandled_error", error, "Không thể hủy khoản thu.");
  }
}

export const POST = guardRoute("payment.void", postHandler);
