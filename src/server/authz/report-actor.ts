import { getRoleOverrides } from "./role-overrides";
import type { AuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import type { ReportActor } from "@/server/reports/application/permissions";
import { effectivePermissions, rbacMode } from "./authorize";

/**
 * Người dùng cho engine báo cáo. `enforce`: quyền hiệu lực quyết định dataset và thao tác nào dùng được. `shadow`: chỉ ghi log
 * "sẽ bị chặn". `off`: không có danh sách nên cho qua như trước. Báo cáo lưu chạy lại bằng quyền của người chạy.
 */
export async function reportActorFor(doctor: AuthenticatedDoctor): Promise<ReportActor> {
  const mode = rbacMode();
  if (mode === "off") return { id: doctor.id };
  const permissions = new Set<string>(effectivePermissions(doctor, await getEntitlementState(), await getRoleOverrides()));
  return mode === "enforce" ? { id: doctor.id, permissions } : { id: doctor.id, shadowPermissions: permissions };
}
