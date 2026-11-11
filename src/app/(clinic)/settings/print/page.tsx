import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getPrintIdentityView } from "@/server/settings/application/print-identity";
import { listPrintTemplates } from "@/server/settings/application/print-templates";
import { PrintSettingsView } from "./print-settings-view";

export const metadata: Metadata = { title: "Mẫu in" };

export default async function PrintSettingsPage() {
  if (!await requirePagePermission("print.manage")) return null;
  const prisma = getPrismaClient();
  const [identity, settings, templates] = await Promise.all([getPrintIdentityView(prisma), prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } }), listPrintTemplates(prisma)]);
  return <PrintSettingsView initial={identity} businessName={settings?.businessName?.trim() || ""} templates={templates} />;
}
