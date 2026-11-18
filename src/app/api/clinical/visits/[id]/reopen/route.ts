import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { reopenCompletedVisit } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Mở lại phiếu khám đã hoàn thành để chỉnh sửa: hoàn kho (bút toán nhập mới) và đưa phiếu/toa về DRAFT.
 * Toa đã bán thuốc tại quầy dược thì phải hủy phiếu bán thuốc trước. Body: { reason } bắt buộc. Bắt buộc header Idempotency-Key.
 */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const idempotencyKey = request.headers.get("idempotency-key");
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const result = await reopenCompletedVisit(id, doctor.id, idempotencyKey, body?.reason, new PrismaDispensePrescriptionRepository(getPrismaClient()));
    schedulePatientAppSync({ force: true });
    return Response.json({ item: result });
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError) return domainErrorResponse(error);
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_reopen_unhandled_error", error, "Không thể mở lại phiếu khám.");
  }
}

export const POST = guardRoute("visit.reopen", postHandler);
