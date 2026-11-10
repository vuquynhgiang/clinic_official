import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { getSettings, SettingsDomainError, updateSettings } from "@/server/settings/application/settings-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, forbiddenResponse, guardRoute } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

// Chưa có RBAC: mọi tài khoản hiện là chủ phòng khám nên đều xem và sửa được. Khi có vai trò, kiểm tra OWNER ở đây.
async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try { return Response.json(await getSettings(getPrismaClient(), await getEntitlementState())); }
  catch (error) { return internalErrorResponse("settings_get_unhandled_error", error, "Không thể tải cấu hình."); }
}

async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = await request.json().catch(() => null);
  // Cổng chung chỉ cần một trong hai quyền; từng phần của yêu cầu cần đúng quyền của phần đó (tên: org.manage, quy trình: workflow.manage).
  const parts = (body ?? {}) as { businessName?: unknown; workflow?: unknown; paraclinicalPayTiming?: unknown };
  if ((parts.businessName !== undefined && !(await canNow(doctor, "org.manage"))) || ((parts.workflow !== undefined || parts.paraclinicalPayTiming !== undefined) && !(await canNow(doctor, "workflow.manage")))) return forbiddenResponse("DENIED_ROLE");
  try { return Response.json(await updateSettings(getPrismaClient(), doctor.id, await getEntitlementState(), body)); }
  catch (error) {
    if (error instanceof SettingsDomainError) return domainErrorResponse(error);
    return internalErrorResponse("settings_update_unhandled_error", error, "Không thể lưu cấu hình.");
  }
}

export const GET = guardRoute(ORGANIZATION_PERMISSIONS, getHandler, { any: true });
export const PUT = guardRoute(["org.manage", "workflow.manage"], putHandler, { any: true });
