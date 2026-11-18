import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { cancelCompletedVisit } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Hủy phiếu khám đã hoàn thành và hoàn kho (bút toán nhập mới đúng lô/vị trí đã xuất) trong một giao dịch.
 * Body: { reason } bắt buộc. Bắt buộc header Idempotency-Key.
 */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const idempotencyKey = request.headers.get("idempotency-key");
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const result = await cancelCompletedVisit(id, doctor.id, idempotencyKey, body?.reason, new PrismaDispensePrescriptionRepository(getPrismaClient()));
    schedulePatientAppSync({ force: true });
    return Response.json({ item: result });
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError) return domainErrorResponse(error);
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_cancel_unhandled_error", error, "Không thể hủy phiếu khám.");
  }
}

export const POST = guardRoute("visit.reopen", postHandler);
