import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { assertNationalRxPrescribableIfHasLines, NationalRxBlockedError } from "@/server/integrations/national-rx/prescribable";
import { getPrismaClient } from "@/server/db/prisma";
import { assertExpiringMedicinesBoughtOutside, PrescriptionExpiryError } from "@/server/clinical/application/prescription-expiry";
import { completeVisit } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/**
 * Hoàn thành phiếu khám (DRAFT → CONFIRMED) và chốt toa; không trừ kho và không tính tiền thuốc (xuất kho và thu tiền ở quầy dược).
 * Bắt buộc header Idempotency-Key.
 */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const idempotencyKey = request.headers.get("idempotency-key");
  try {
    const { id } = await context.params;
    await assertNationalRxPrescribableIfHasLines(getPrismaClient(), id);
    await assertExpiringMedicinesBoughtOutside(getPrismaClient(), id);
    const result = await completeVisit(id, doctor.id, idempotencyKey, new PrismaDispensePrescriptionRepository(getPrismaClient()));
    schedulePatientAppSync({ force: true });
    return Response.json({ item: result });
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError || error instanceof NationalRxBlockedError || error instanceof PrescriptionExpiryError) return domainErrorResponse(error);
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_visit_complete_unhandled_error", error, "Không thể hoàn thành phiếu khám.");
  }
}

export const POST = guardRoute("visit.complete", postHandler);
