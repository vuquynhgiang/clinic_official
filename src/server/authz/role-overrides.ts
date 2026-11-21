import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/prisma";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/shared/ecosystem-roles";
import { BASELINE_PERMISSIONS, isPermission, type Permission } from "./permissions";
import { ROLE_PERMISSIONS } from "./role-matrix";
import { currentTenantId } from "@/server/tenancy/tenant-context";

/** Quyền chủ phòng khám đã chỉnh cho từng vai trò; vai trò không có mặt thì dùng ma trận mặc định. */
export type RoleOverrides = Partial<Record<AssignableRole, readonly Permission[]>>;

const CACHE_MS = 15_000;
const cacheByTenant = new Map<string, { at: number; value: RoleOverrides }>();
const scope = () => currentTenantId() ?? "default";

/** Quyền cơ bản ai cũng có nên không đưa vào danh sách chỉnh được. */
export const EDITABLE_PERMISSIONS = (all: readonly Permission[]): Permission[] => all.filter((permission) => !BASELINE_PERMISSIONS.includes(permission));

export const isAssignableRole = (value: string): value is AssignableRole => (ASSIGNABLE_ROLES as readonly string[]).includes(value);

/** Đọc bản đè từ DB (cache ngắn trong tiến trình, đổi thì xóa cache). Lỗi đọc thì dùng mặc định để không khóa nhầm phòng khám. */
export async function getRoleOverrides(prisma: PrismaClient = getPrismaClient()): Promise<RoleOverrides> {
  const caching = !process.env.VITEST;
  const cache = cacheByTenant.get(scope());
  if (caching && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const rows = await prisma.rolePermissionOverride.findMany();
    const value: RoleOverrides = {};
    for (const row of rows) if (isAssignableRole(row.role)) value[row.role] = row.permissions.filter(isPermission);
    if (caching) cacheByTenant.set(scope(), { at: Date.now(), value });
    return value;
  } catch (error) {
    console.error("role_overrides_load_failed", error);
    return cache?.value ?? {};
  }
}

export const clearRoleOverridesCache = (): void => { cacheByTenant.delete(scope()); };

export const defaultPermissionsOf = (role: AssignableRole): readonly Permission[] => ROLE_PERMISSIONS[role];
