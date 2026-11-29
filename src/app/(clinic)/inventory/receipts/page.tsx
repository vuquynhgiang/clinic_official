import { loadLocationOptions } from "@/server/inventory/adapters/location-options";
import type { Metadata } from "next";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import { requirePagePermission, withoutCostFor } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { initializeLocations } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { PrismaSupplierRepository } from "@/server/inventory/adapters/prisma-supplier-repository";
import { ReceiptManagement } from "./receipt-management";

export const metadata: Metadata = { title: "Nhập kho" };

export default async function ReceiptsPage() {
  const doctor = await requirePagePermission("stock.view");
  if (!doctor) return null;
  const db = getPrismaClient();
  let locations = await loadLocationOptions(db);
  const locationCount = await db.location.count();
  if (locations.length === 0 && locationCount === 0) {
    await initializeLocations(doctor.id, new PrismaLocationLotRepository(db));
    locations = await loadLocationOptions(db);
  }
  const medicines = await db.medicine.findMany({ where: { active: true }, select: { id: true, name: true, unitBase: true, conversionUnit: true, prescribingUnit: true, purchasePrice: true, price: true }, orderBy: { name: "asc" } });
  const medicineOptions = medicines.map((medicine) => ({ ...medicine, unitBase: UNIT_LABEL_BY_CODE[medicine.unitBase] }));
  const suppliers = await new PrismaSupplierRepository(db).list();
  return <ReceiptManagement locations={locations} suppliers={suppliers} medicines={await withoutCostFor(doctor, medicineOptions)} />;
}
