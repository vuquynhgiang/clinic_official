import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { StockManagement } from "./stock-management";

export default async function StockPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const initial = await listStock({}, new PrismaInventoryStockRepository(getPrismaClient()));
  const initialItems = initial.items.map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString(), lot: { ...item.lot, expiredDate: item.lot.expiredDate?.toISOString() ?? null } }));
  return <ClinicShell displayName={doctor.displayName}><StockManagement initialItems={initialItems} initialTotal={initial.total} initialTotalPages={initial.totalPages} /></ClinicShell>;
}
