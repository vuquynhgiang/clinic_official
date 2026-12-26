import type { Metadata } from "next";
import { canNow, requirePagePermission } from "@/server/authz/guards";
import { PharmacyWorkspace } from "./pharmacy-workspace";

export const metadata: Metadata = { title: "Quầy dược" };

export default async function PharmacyPage() {
  // Gói mất cờ kho (D58): người có quyền hủy vẫn vào xem và hủy phiếu bán cũ; bán mới bị chặn theo quyền.
  const doctor = await requirePagePermission(["pharmacy.dispense", "pharmacy.void"]);
  if (!doctor) return null;
  return <PharmacyWorkspace canVoid={await canNow(doctor, "pharmacy.void")} canDispense={await canNow(doctor, "pharmacy.dispense")} />;
}
