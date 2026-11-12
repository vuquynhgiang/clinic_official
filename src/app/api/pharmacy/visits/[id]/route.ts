import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PharmacyDomainError } from "@/server/pharmacy/pharmacy-command";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { pharmacyErrorResponse, requireDoctor, unauthorized } from "../../_shared";

export const runtime = "nodejs";

/** Toa của một phiếu khám: số đã kê, đã bán, còn lại từng dòng và lịch sử phiếu bán thuốc. */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!await requireDoctor()) return unauthorized();
  try {
    const id = (await context.params).id;
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw new PharmacyDomainError("VALIDATION_ERROR", "Mã lượt khám không hợp lệ.");
    return Response.json({ item: await new PrismaPharmacyRepository(getPrismaClient()).getVisitDetail(id.toLowerCase()) });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_visit_unhandled_error"); }
}

export const GET = guardRoute("pharmacy.dispense", getHandler);
