import type { Metadata } from "next";
import { canNow, requirePagePermission } from "@/server/authz/guards";
import { PharmacyWorkspace } from "./pharmacy-workspace";

export const metadata: Metadata = { title: "Quầy dược" };

export default async function PharmacyPage() {
  const doctor = await requirePagePermission("pharmacy.dispense");
  if (!doctor) return null;
  return <PharmacyWorkspace canVoid={await canNow(doctor, "pharmacy.void")} />;
}
