import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { isFeatureEnabled } from "@/server/entitlement/feature-flags";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/shared/ecosystem-roles";
import { BASELINE_PERMISSIONS, PERMISSIONS, type Permission } from "./permissions";
import type { RoleOverrides } from "./role-overrides";
import { IMPLIED_PERMISSIONS, OWNER_PERMISSIONS, PERMISSION_PLAN_FLAGS, ROLE_PERMISSIONS } from "./role-matrix";

export type AuthzSubject = { roles?: readonly string[]; isOwner?: boolean };
export type Decision = { allowed: true } | { allowed: false; reason: "DENIED_ROLE" | "DENIED_PLAN" };

export type RbacMode = "off" | "shadow" | "enforce";

/** `off` (mặc định): không đổi hành vi. `shadow`: chỉ ghi log "sẽ bị chặn". `enforce`: chặn thật. Giá trị lạ coi là `off`. */
export function rbacMode(env: NodeJS.ProcessEnv = process.env): RbacMode {
  const value = env.RBAC_MODE?.trim().toLowerCase();
  return value === "shadow" || value === "enforce" ? value : "off";
}

/** Quyền theo vai trò, chưa áp cờ gói. Vai trò lạ bị bỏ qua (không cấp gì). */
export function rolePermissions(subject: AuthzSubject, overrides: RoleOverrides = {}): Set<Permission> {
  const granted = new Set<Permission>(BASELINE_PERMISSIONS);
  if (subject.isOwner) OWNER_PERMISSIONS.forEach((permission) => granted.add(permission));
  for (const role of subject.roles ?? []) {
    if ((ASSIGNABLE_ROLES as readonly string[]).includes(role)) (overrides[role as AssignableRole] ?? ROLE_PERMISSIONS[role as AssignableRole]).forEach((permission) => granted.add(permission));
  }
  for (const permission of [...granted]) IMPLIED_PERMISSIONS[permission]?.forEach((implied) => granted.add(implied));
  return granted;
}

const planAllows = (permission: Permission, state: EntitlementState): boolean => {
  const flag = PERMISSION_PLAN_FLAGS[permission];
  return !flag || isFeatureEnabled(state, flag);
};

export function authorize(subject: AuthzSubject, permission: Permission, state: EntitlementState, overrides: RoleOverrides = {}): Decision {
  if (!rolePermissions(subject, overrides).has(permission)) return { allowed: false, reason: "DENIED_ROLE" };
  return planAllows(permission, state) ? { allowed: true } : { allowed: false, reason: "DENIED_PLAN" };
}

/** Quyền hiệu lực = quyền theo vai trò giao cờ gói, theo thứ tự của danh mục. */
export function effectivePermissions(subject: AuthzSubject, state: EntitlementState, overrides: RoleOverrides = {}): Permission[] {
  const granted = rolePermissions(subject, overrides);
  return PERMISSIONS.filter((permission) => granted.has(permission) && planAllows(permission, state));
}
