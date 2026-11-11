import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { assertNationalRxPrescribableIfHasLines, NationalRxBlockedError } from "@/server/integrations/national-rx/prescribable";
import { getPrismaClient } from "@/server/db/prisma";
import { completeVisit } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Hoàn thành phiếu khám (DRAFT → CONFIRMED) và trừ tồn kho theo toa trong cùng một giao dịch.
 * Body tùy chọn: { allocations: [{ lineId, stockId, quantityBase }] } để chọn lô thủ công thay FEFO.
 * Bắt buộc header Idempotency-Key.
 */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const idempotencyKey = request.headers.get("idempotency-key");
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    await assertNationalRxPrescribableIfHasLines(getPrismaClient(), id);
    const result = await completeVisit(id, doctor.id, idempotencyKey, new PrismaDispensePrescriptionRepository(getPrismaClient()), body?.allocations);
    return Response.json({ item: result });
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError || error instanceof NationalRxBlockedError) return domainErrorResponse(error);
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_complete_unhandled_error", error, "Không thể hoàn thành phiếu khám.");
  }
}

export const POST = guardRoute("visit.complete", postHandler);
