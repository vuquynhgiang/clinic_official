import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { listMedicines } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { getPrismaClient } from "@/server/db/prisma";
import { MedicineCatalog } from "../medicine-catalog";

export const metadata: Metadata = { title: "Danh mục thuốc" };

export default async function MedicineCatalogPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  const initial = await listMedicines({ active: "all", page: 1, pageSize: 10 }, new PrismaMedicineRepository(getPrismaClient()));
  return <MedicineCatalog initialItems={initial.items} initialTotal={initial.total} initialTotalPages={initial.totalPages} />;
}
