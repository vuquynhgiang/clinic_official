import { getRoleOverrides } from "./role-overrides";
import { resolveAssistantActor, type AssistantActor, type AssistantPermission } from "@/server/assistant/domain/permissions";
import type { AuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { effectivePermissions, rbacMode } from "./authorize";
import type { Permission } from "./permissions";

/**
 * Quyền của công cụ Trợ lý AI suy ra từ quyền nghiệp vụ (rbac-spec mục 4). Công cụ chạy với quyền của người đang chat,
 * không bao giờ rộng hơn: `draft.confirm` và `document.confirm` là cổng chung, quyền theo từng loại phiếu kiểm thêm ở nơi xác nhận.
 */
const ASSISTANT_FROM_RBAC: ReadonlyArray<[AssistantPermission, readonly Permission[]]> = [
  ["stock.read", ["stock.view"]],
  ["stock.cost.read", ["stock.cost.view"]],
  ["report.read", ["report.view"]],
  ["receipt.draft.create", ["stock.receive"]],
  ["issue.draft.create", ["stock.adjust"]],
  ["draft.confirm", ["stock.receive", "stock.adjust"]],
  ["document.confirm", ["stock.receive", "stock.adjust"]],
];

/** Chế độ off và shadow giữ hành vi cũ (đủ mọi quyền của trợ lý); enforce cấp theo vai trò giao cờ gói. */
export async function assistantActorFor(doctor: AuthenticatedDoctor): Promise<AssistantActor> {
  const base = resolveAssistantActor(doctor);
  if (rbacMode() !== "enforce") return base;
  const effective = new Set<string>(effectivePermissions(doctor, await getEntitlementState(), await getRoleOverrides()));
  const permissions = new Set<AssistantPermission>(ASSISTANT_FROM_RBAC.filter(([, needed]) => needed.some((permission) => effective.has(permission))).map(([granted]) => granted));
  return { ...base, permissions, effective };
}
