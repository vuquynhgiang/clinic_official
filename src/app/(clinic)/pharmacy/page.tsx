import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { PharmacyWorkspace } from "./pharmacy-workspace";

export const metadata: Metadata = { title: "Quầy dược" };

export default async function PharmacyPage() {
  if (!await requirePagePermission("pharmacy.dispense")) return null;
  return <PharmacyWorkspace />;
}
