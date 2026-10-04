import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { initializeLocations } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { ReceiptManagement } from "./receipt-management";

export const metadata: Metadata = { title: "Nhập kho" };

export default async function ReceiptsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const db = getPrismaClient();
  let locations = await db.location.findMany({ where: { active: true }, orderBy: { level: "asc" } });
  const locationCount = await db.location.count();
  if (locations.length === 0 && locationCount === 0) {
    await initializeLocations(doctor.id, new PrismaLocationLotRepository(db));
    locations = await db.location.findMany({ where: { active: true }, orderBy: { level: "asc" } });
  }
  const medicines = await db.medicine.findMany({ where: { active: true }, select: { id: true, name: true, unitBase: true, purchasePrice: true, price: true }, orderBy: { name: "asc" } });
  const unitLabels = { BOX: "Hộp", PIECE: "Cái" } as const;
  const medicineOptions = medicines.map((medicine) => ({ ...medicine, unitBase: unitLabels[medicine.unitBase] }));
  return <ClinicShell displayName={doctor.displayName}><ReceiptManagement locations={locations} medicines={medicineOptions} /></ClinicShell>;
}
