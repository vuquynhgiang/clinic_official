import { guardRoute } from "@/server/authz/guards";
import { getIcd10Summary } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  try { return Response.json(await getIcd10Summary(getPrismaClient())); }
  catch (error) { return internalErrorResponse("icd10_summary_unhandled_error", error, "Không thể tải danh mục mã bệnh."); }
}

export const GET = guardRoute("catalog.view", getHandler);
