import type { Metadata } from "next";
import { ecosystemPortalLink, PORTAL_PATHS } from "@/server/entitlement/portal-url";
import { requirePagePermission } from "@/server/authz/guards";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemBranches } from "@/server/entitlement/staff-client";
import { BranchesView } from "./branches-view";

export const metadata: Metadata = { title: "Chi nhánh" };

export default async function BranchesPage() {
  const doctor = await requirePagePermission("org.view");
  if (!doctor) return null;
  const [branches, state] = await Promise.all([fetchEcosystemBranches(), getEntitlementState()]);
  return <BranchesView portalHref={ecosystemPortalLink(PORTAL_PATHS.branches)} source={branches.source} branches={branches.source === "ok" ? branches.data : []} maxBranches={state.entitlement?.quotas.max_branches ?? null} multiBranchEnabled={state.entitlement?.flags.ALLOW_MULTI_BRANCH === true} />;
}
