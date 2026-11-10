import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemBranches } from "@/server/entitlement/staff-client";
import { BranchesView } from "./branches-view";

export const metadata: Metadata = { title: "Chi nhánh" };

export default async function BranchesPage() {
  const doctor = await requirePagePermission(ORGANIZATION_PERMISSIONS);
  if (!doctor) return null;
  const [branches, state] = await Promise.all([fetchEcosystemBranches(), getEntitlementState()]);
  return <BranchesView source={branches.source} branches={branches.source === "ok" ? branches.data : []} maxBranches={state.entitlement?.quotas.max_branches ?? null} multiBranchEnabled={state.entitlement?.flags.ALLOW_MULTI_BRANCH === true} />;
}
