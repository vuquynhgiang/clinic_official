import type { Metadata } from "next";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import { requirePagePermission, withoutCostFor } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { initializeLocations } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { ReceiptManagement } from "./receipt-management";

export const metadata: Metadata = { title: "Nhập kho" };

export default async function ReceiptsPage() {
  const doctor = await requirePagePermission("stock.view");
  if (!doctor) return null;
  const db = getPrismaClient();
  let locations = await db.location.findMany({ where: { active: true }, orderBy: { level: "asc" } });
  const locationCount = await db.location.count();
  if (locations.length === 0 && locationCount === 0) {
    await initializeLocations(doctor.id, new PrismaLocationLotRepository(db));
    locations = await db.location.findMany({ where: { active: true }, orderBy: { level: "asc" } });
  }
  const medicines = await db.medicine.findMany({ where: { active: true }, select: { id: true, name: true, unitBase: true, purchasePrice: true, price: true }, orderBy: { name: "asc" } });
  const medicineOptions = medicines.map((medicine) => ({ ...medicine, unitBase: UNIT_LABEL_BY_CODE[medicine.unitBase] }));
  return <ReceiptManagement locations={locations} medicines={await withoutCostFor(doctor, medicineOptions)} />;
}
