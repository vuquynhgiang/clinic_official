import { getRoleOverrides } from "@/server/authz/role-overrides";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { effectivePermissions, rbacMode } from "@/server/authz/authorize";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ authenticated: false }, { status: 401 });
    // `permissions` là quyền hiệu lực (vai trò giao cờ gói); chỉ có tác dụng chặn khi `enforced` là true (RBAC_MODE=enforce).
    // Giao diện và mobile ẩn bớt theo danh sách này, còn backend mới là nơi quyết định.
    const mode = rbacMode();
    return Response.json({
      authenticated: true,
      doctor: { displayName: doctor.displayName, isOwner: doctor.isOwner ?? false, roles: doctor.roles ?? [] },
      rbac: { mode, enforced: mode === "enforce", permissions: effectivePermissions(doctor, await getEntitlementState(), await getRoleOverrides()) },
    });
  } catch (error) {
    return internalErrorResponse("auth_session_get_unhandled_error", error, "Không thể kiểm tra phiên đăng nhập.");
  }
}
