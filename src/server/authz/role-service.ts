import { z } from "zod";
import { upsertBy } from "@/server/shared/upsert";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/shared/ecosystem-roles";
import { BASELINE_PERMISSIONS, PERMISSIONS, isPermission, type Permission } from "./permissions";
import { clearRoleOverridesCache, defaultPermissionsOf, getRoleOverrides, isAssignableRole } from "./role-overrides";

export class RoleDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND">("RoleDomainError") {}

export type RoleView = { role: AssignableRole; permissions: Permission[]; defaults: Permission[]; customized: boolean };

const editable = (permissions: readonly Permission[]): Permission[] => PERMISSIONS.filter((permission) => permissions.includes(permission) && !BASELINE_PERMISSIONS.includes(permission));

export async function listRoles(prisma: PrismaClient): Promise<RoleView[]> {
  const overrides = await getRoleOverrides(prisma);
  return ASSIGNABLE_ROLES.map((role) => {
    const override = overrides[role];
    const defaults = editable(defaultPermissionsOf(role));
    return { role, permissions: override ? editable(override) : defaults, defaults, customized: Boolean(override) };
  });
}

const BodySchema = z.object({ permissions: z.array(z.string()).max(PERMISSIONS.length) }).strict();

function assertRole(role: string): AssignableRole {
  if (!isAssignableRole(role)) throw new RoleDomainError("NOT_FOUND", "Không có vai trò này.");
  return role;
}

/** Đặt toàn bộ quyền của vai trò. Trùng với mặc định thì xóa bản đè để trạng thái "mặc định" luôn có một biểu diễn duy nhất. */
export async function saveRolePermissions(prisma: PrismaClient, actorId: string, roleInput: string, body: unknown): Promise<RoleView> {
  const role = assertRole(roleInput);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) throw new RoleDomainError("VALIDATION_ERROR", "Danh sách quyền không hợp lệ.");
  const unknown = parsed.data.permissions.find((permission) => !isPermission(permission));
  if (unknown) throw new RoleDomainError("VALIDATION_ERROR", `Quyền không tồn tại: ${unknown}.`);
  const next = editable(parsed.data.permissions as Permission[]);
  const defaults = editable(defaultPermissionsOf(role));
  const before = (await listRoles(prisma)).find((item) => item.role === role)!;
  const same = next.length === defaults.length && next.every((permission, index) => permission === defaults[index]);
  const unchanged = next.length === before.permissions.length && next.every((permission, index) => permission === before.permissions[index]);
  if (!unchanged) {
    await prisma.$transaction(async (transaction) => {
      if (same) await transaction.rolePermissionOverride.deleteMany({ where: { role } });
      else await upsertBy(transaction.rolePermissionOverride, { role }, { role, permissions: next, updatedBy: actorId }, { permissions: next, updatedBy: actorId });
      await transaction.auditEvent.create({ data: { actorId, action: "rbac.role.update", objectType: "role", objectId: role, metadata: { from: before.permissions, to: next } as unknown as Prisma.InputJsonValue } });
    });
    clearRoleOverridesCache();
  }
  return (await listRoles(prisma)).find((item) => item.role === role)!;
}

export async function resetRolePermissions(prisma: PrismaClient, actorId: string, roleInput: string): Promise<RoleView> {
  const role = assertRole(roleInput);
  return saveRolePermissions(prisma, actorId, role, { permissions: defaultPermissionsOf(role) });
}
