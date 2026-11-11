import { guardRoute } from "@/server/authz/guards";
import { searchIcd10 } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Tìm mã bệnh ICD-10 để chọn chẩn đoán: ?search=...&limit=20. */
async function getHandler(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    return Response.json({ items: await searchIcd10(getPrismaClient(), params.get("search") ?? "", Number(params.get("limit") ?? 20)) });
  } catch (error) { return internalErrorResponse("icd10_search_unhandled_error", error, "Không thể tìm mã bệnh."); }
}

export const GET = guardRoute("visit.view", getHandler);
