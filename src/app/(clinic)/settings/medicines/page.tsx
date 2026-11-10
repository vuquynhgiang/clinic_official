import type { Metadata } from "next";
import { requirePagePermission, withoutCostFor } from "@/server/authz/guards";
import { listMedicines } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { getPrismaClient } from "@/server/db/prisma";
import { MedicineCatalog } from "../../inventory/medicine-catalog";

export const metadata: Metadata = { title: "Thuốc và dụng cụ y tế" };

export default async function MedicineCatalogPage() {
  const doctor = await requirePagePermission("catalog.view");
  if (!doctor) return null;
  const initial = await listMedicines({ active: "all", page: 1, pageSize: 10 }, new PrismaMedicineRepository(getPrismaClient()));
  return <MedicineCatalog initialItems={await withoutCostFor(doctor, initial.items)} initialTotal={initial.total} initialTotalPages={initial.totalPages} />;
}
