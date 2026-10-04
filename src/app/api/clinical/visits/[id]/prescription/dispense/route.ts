import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { dispensePrescription } from "@/server/inventory/application/dispense-prescription-service";
import { PrismaDispensePrescriptionRepository } from "@/server/inventory/adapters/prisma-dispense-prescription-repository";
import { DispensePrescriptionDomainError } from "@/server/inventory/domain/dispense-prescription-command";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const idempotencyKey = request.headers.get("idempotency-key");
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const result = await dispensePrescription(id, doctor.id, idempotencyKey, new PrismaDispensePrescriptionRepository(getPrismaClient()), body?.allocations);
    return Response.json({ item: result });
  } catch (error) {
    if (error instanceof DispensePrescriptionDomainError) return domainErrorResponse(error);
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_prescription_dispense_unhandled_error", error, "Không thể trừ tồn kho cho toa thuốc.");
  }
}
