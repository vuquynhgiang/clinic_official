import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { CatalogDomainError, setTreatmentFormActive } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Bật hoặc tắt một hình thức điều trị cho phòng khám. Body { active: boolean }. */
async function patchHandler(request: Request, context: { params: Promise<{ code: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { active?: unknown } | null;
  try { return Response.json({ item: await setTreatmentFormActive(getPrismaClient(), (await context.params).code, body?.active, doctor.id) }); }
  catch (error) {
    if (error instanceof CatalogDomainError) return domainErrorResponse(error);
    return internalErrorResponse("treatment_form_toggle_unhandled_error", error, "Không thể cập nhật hình thức điều trị.");
  }
}

export const PATCH = guardRoute("catalog.manage", patchHandler);
