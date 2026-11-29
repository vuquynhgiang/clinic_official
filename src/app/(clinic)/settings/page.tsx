import type { Metadata } from "next";
import { getBranding } from "@/server/settings/application/branding";
import { requirePagePermission } from "@/server/authz/guards";
import { ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { getSettings } from "@/server/settings/application/settings-service";
import { getNationalRxSection } from "@/server/integrations/national-rx/settings";
import { SettingsWorkspace } from "./settings-workspace";

export const metadata: Metadata = { title: "Cấu hình hệ thống" };

export default async function SettingsPage() {
  const doctor = await requirePagePermission(ORGANIZATION_PERMISSIONS);
  if (!doctor) return null;
  const prisma = getPrismaClient();
  return <SettingsWorkspace brandColor={(await getBranding(prisma)).color} initial={{ ...(await getSettings(prisma, await getEntitlementState())), nationalRx: await getNationalRxSection(prisma) }} />;
}
