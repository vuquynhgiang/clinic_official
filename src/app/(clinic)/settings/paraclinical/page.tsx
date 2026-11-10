import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { ParaclinicalServicesView } from "./services-view";

export const metadata: Metadata = { title: "Dịch vụ cận lâm sàng" };

export default async function ParaclinicalSettingsPage() {
  if (!await requirePagePermission("paraclinical.catalog")) return null;
  const prisma = getPrismaClient();
  const active = await isParaclinicalStageActive(prisma, await getEntitlementState());
  const services = active ? await new PrismaParaclinicalRepository(prisma).listServices(true) : [];
  return <ParaclinicalServicesView active={active} initial={services} />;
}
