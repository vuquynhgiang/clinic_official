import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { getSettings, SettingsDomainError, updateSettings } from "@/server/settings/application/settings-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

// Chưa có RBAC: mọi tài khoản hiện là chủ phòng khám nên đều xem và sửa được. Khi có vai trò, kiểm tra OWNER ở đây.
export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try { return Response.json(await getSettings(getPrismaClient(), await getEntitlementState())); }
  catch (error) { return internalErrorResponse("settings_get_unhandled_error", error, "Không thể tải cấu hình."); }
}

export async function PUT(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = await request.json().catch(() => null);
  try { return Response.json(await updateSettings(getPrismaClient(), doctor.id, await getEntitlementState(), body)); }
  catch (error) {
    if (error instanceof SettingsDomainError) return domainErrorResponse(error);
    return internalErrorResponse("settings_update_unhandled_error", error, "Không thể lưu cấu hình.");
  }
}
