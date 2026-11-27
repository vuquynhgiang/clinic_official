import { guardRoute } from "@/server/authz/guards";
import { searchNationalDrugs } from "@/server/medicine/application/national-drug-service";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { clinicToday } from "@/shared/clinic-date";

export const runtime = "nodejs";

/** Tra danh mục thuốc dùng chung (Cục QLD) để điền sẵn khi thêm thuốc: ?search=...&limit=20. */
async function getHandler(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    return Response.json({ items: await searchNationalDrugs(getPrismaClient(), params.get("search") ?? "", clinicToday(), Number(params.get("limit") ?? 20) || 20) });
  } catch (error) { return internalErrorResponse("national_drug_search_unhandled_error", error, "Không thể tra danh mục thuốc quốc gia."); }
}

export const GET = guardRoute("catalog.view", getHandler);
