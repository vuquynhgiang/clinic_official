import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPaymentRepository } from "@/server/clinical/adapters/prisma-payment-repository";
import { parseCollectInput, parsePaymentKey, parsePaymentVisitId, PaymentDomainError } from "@/server/clinical/domain/payment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Thu tiền tại quầy thu ngân: số tiền do backend tính, body { method: CASH | TRANSFER | CARD }. Bắt buộc header Idempotency-Key. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const visitId = parsePaymentVisitId((await context.params).id);
    const key = parsePaymentKey(request.headers.get("idempotency-key"));
    const { method } = parseCollectInput(await request.json().catch(() => ({})));
    const result = await new PrismaPaymentRepository(getPrismaClient()).collect(visitId, doctor.id, key, method);
    return Response.json({ item: { ...result.payment, paidAt: result.payment.paidAt.toISOString(), voidedAt: null } }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof PaymentDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_payment_collect_unhandled_error", error, "Không thể thu tiền.");
  }
}

export const POST = guardRoute("payment.collect", postHandler);
