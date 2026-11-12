import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { pharmacyErrorResponse, requireDoctor, unauthorized } from "../_shared";

export const runtime = "nodejs";

/** Phiếu khám đã hoàn thành còn thuốc chưa bán ở quầy dược. */
async function getHandler(request: Request): Promise<Response> {
  if (!await requireDoctor()) return unauthorized();
  try {
    const search = new URL(request.url).searchParams.get("search") ?? "";
    return Response.json({ items: await new PrismaPharmacyRepository(getPrismaClient()).listPending(search.slice(0, 100)) });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_queue_unhandled_error"); }
}

export const GET = guardRoute("pharmacy.dispense", getHandler);
