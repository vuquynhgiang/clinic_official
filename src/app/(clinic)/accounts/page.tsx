import type { Metadata } from "next";
import { listAccounts } from "@/server/accounts/application/account-service";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { fetchEcosystemStaff } from "@/server/entitlement/staff-client";
import { AccountsWorkspace } from "./accounts-workspace";

export const metadata: Metadata = { title: "Tài khoản" };

export default async function AccountsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  return <AccountsWorkspace initial={await listAccounts(getPrismaClient(), await getEntitlementState(), await fetchEcosystemStaff(), doctor.id)} />;
}
