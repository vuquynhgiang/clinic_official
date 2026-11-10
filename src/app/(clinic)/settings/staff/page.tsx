import type { Metadata } from "next";
import { listAccounts } from "@/server/accounts/application/account-service";
import { ecosystemPortalLink, PORTAL_PATHS } from "@/server/entitlement/portal-url";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemBranches, fetchEcosystemStaff } from "@/server/entitlement/staff-client";
import { StaffWorkspace } from "./staff-workspace";

export const metadata: Metadata = { title: "Nhân viên" };

export default async function StaffPage() {
  const doctor = await requirePagePermission("staff.view");
  if (!doctor) return null;
  const [state, staff, branches] = await Promise.all([getEntitlementState(), fetchEcosystemStaff(), fetchEcosystemBranches()]);
  const initial = await listAccounts(getPrismaClient(), state, staff, doctor.id);
  const branchNames = Object.fromEntries(branches.source === "ok" ? branches.data.map((branch) => [branch.id, branch.name]) : []);
  return <StaffWorkspace portalHref={ecosystemPortalLink(PORTAL_PATHS.staff)} initial={initial} branchNames={branchNames} />;
}
