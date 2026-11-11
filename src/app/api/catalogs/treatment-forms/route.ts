import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { canNow, guardRoute } from "@/server/authz/guards";
import { listTreatmentForms } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Hình thức điều trị đang dùng; `?all=1` (cần quyền quản lý danh mục) trả cả mã đang tắt. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const wantsAll = new URL(request.url).searchParams.get("all") === "1";
    const includeInactive = wantsAll && await canNow(doctor, "catalog.manage");
    return Response.json({ items: await listTreatmentForms(getPrismaClient(), { includeInactive }) });
  } catch (error) { return internalErrorResponse("treatment_forms_list_unhandled_error", error, "Không thể tải hình thức điều trị."); }
}

export const GET = guardRoute("visit.view", getHandler);
