import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { lookupMedicineBarcode } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const barcode = new URL(request.url).searchParams.get("barcode");
    const result = await lookupMedicineBarcode(barcode, new PrismaMedicineRepository(getPrismaClient()));
    if (!result) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy quy cách đang hiệu lực cho barcode." } }, { status: 404 });
    return Response.json(result);
  } catch (error) {
    if (error instanceof MedicineDomainError) return domainErrorResponse(error);
    return internalErrorResponse("medicine_lookup_unhandled_error", error, "Không thể tra cứu barcode.");
  }
}

export const GET = guardRoute("catalog.view", getHandler, { redactCost: true });
