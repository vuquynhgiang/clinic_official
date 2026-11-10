import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { getSettings } from "@/server/settings/application/settings-service";
import { SettingsWorkspace } from "./settings-workspace";

export const metadata: Metadata = { title: "Cấu hình hệ thống" };

export default async function SettingsPage() {
  const doctor = await requirePagePermission(ORGANIZATION_PERMISSIONS);
  if (!doctor) return null;
  return <SettingsWorkspace initial={await getSettings(getPrismaClient(), await getEntitlementState())} />;
}
