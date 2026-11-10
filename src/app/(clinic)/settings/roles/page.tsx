import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import { listRoles } from "@/server/authz/role-service";
import { getPrismaClient } from "@/server/db/prisma";
import { RolesView } from "./roles-view";

export const metadata: Metadata = { title: "Vai trò" };

export default async function RolesPage() {
  const doctor = await requirePagePermission(ORGANIZATION_PERMISSIONS);
  if (!doctor) return null;
  const prisma = getPrismaClient();
  const [roles, accounts] = await Promise.all([listRoles(prisma), prisma.doctorAccount.findMany({ where: { active: true }, select: { roles: true, isOwner: true } })]);
  const holders: Record<string, number> = {};
  for (const account of accounts) for (const role of account.roles) holders[role] = (holders[role] ?? 0) + 1;
  return <RolesView initial={roles} holders={holders} />;
}
