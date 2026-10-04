import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { listMedicines } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { getPrismaClient } from "@/server/db/prisma";
import { MedicineCatalog } from "../medicine-catalog";

export const metadata: Metadata = { title: "Danh mục thuốc" };

export default async function MedicineCatalogPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const initial = await listMedicines({ active: "all", page: 1, pageSize: 10 }, new PrismaMedicineRepository(getPrismaClient()));
  return <ClinicShell displayName={doctor.displayName}><MedicineCatalog initialItems={initial.items} initialTotal={initial.total} initialTotalPages={initial.totalPages} /></ClinicShell>;
}
