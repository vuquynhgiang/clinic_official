import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getNationalRxSettings, listDoctorReadiness } from "@/server/integrations/national-rx/settings";
import { NationalRxSettingsView } from "./national-rx-settings-view";

export const metadata: Metadata = { title: "Đơn thuốc quốc gia" };

export default async function NationalRxSettingsPage() {
  if (!await requirePagePermission("integration.manage")) return null;
  const prisma = getPrismaClient();
  const [initial, doctors] = await Promise.all([getNationalRxSettings(prisma), listDoctorReadiness(prisma)]);
  return <NationalRxSettingsView initial={initial} initialDoctors={doctors} />;
}
