import type { Metadata } from "next";
import { ecosystemPortalLink, PORTAL_PATHS } from "@/server/entitlement/portal-url";
import { requirePagePermission } from "@/server/authz/guards";
import { fetchEcosystemRoles, fetchEcosystemStaff } from "@/server/entitlement/staff-client";
import { RolesView } from "./roles-view";

export const metadata: Metadata = { title: "Vai trò" };

export default async function RolesPage() {
  const doctor = await requirePagePermission("org.view");
  if (!doctor) return null;
  const [roles, staff] = await Promise.all([fetchEcosystemRoles(), fetchEcosystemStaff()]);
  const holders: Record<string, number> = {};
  if (staff.source === "ok") for (const member of staff.items) { for (const role of member.isOwner ? ["OWNER"] : member.roles) holders[role] = (holders[role] ?? 0) + 1; }
  return <RolesView portalHref={ecosystemPortalLink(PORTAL_PATHS.roles)} source={roles.source} roles={roles.source === "ok" ? roles.data : null} holders={holders} />;
}
