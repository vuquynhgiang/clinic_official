import { guardRoute } from "@/server/authz/guards";
import { listAvailableNationalDrugs, searchNationalDrugs } from "@/server/medicine/application/national-drug-service";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { clinicToday } from "@/shared/clinic-date";

export const runtime = "nodejs";

/** Tra danh mục thuốc dùng chung (Cục QLD) để điền sẵn khi thêm thuốc: ?search=...&limit=20[&catalog=1 kèm trạng thái "đã có trong danh mục"]. */
async function getHandler(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    // ?available=1&page=&pageSize=&search=: thuốc phòng khám CHƯA có, phân trang (popup thêm hàng loạt).
    if (params.get("available") === "1") {
      return Response.json(await listAvailableNationalDrugs(getPrismaClient(), { search: params.get("search") ?? "", page: Number(params.get("page") ?? 1), pageSize: Number(params.get("pageSize") ?? 20), today: clinicToday() }));
    }
    return Response.json({ items: await searchNationalDrugs(getPrismaClient(), params.get("search") ?? "", clinicToday(), Number(params.get("limit") ?? 20) || 20, { withCatalog: params.get("catalog") === "1" }) });
  } catch (error) { return internalErrorResponse("national_drug_search_unhandled_error", error, "Không thể tra danh mục thuốc quốc gia."); }
}

export const GET = guardRoute("catalog.view", getHandler);
