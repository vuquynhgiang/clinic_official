import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import type { StockRecord } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { CountManagement } from "./count-management";

export default async function CountPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const prisma = getPrismaClient();
  const repository = new PrismaInventoryStockRepository(prisma);
  const [initial, locations] = await Promise.all([
    listStock({ view: "location", page: 1, pageSize: 100 }, repository),
    prisma.location.findMany({ orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } }),
  ]);
  const initialItems = initial.items.filter((item): item is StockRecord => item.scope === "location").map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString(), lot: { ...item.lot, expiredDate: item.lot.expiredDate?.toISOString() ?? null } }));
  return <ClinicShell displayName={doctor.displayName}><CountManagement initialItems={initialItems} initialTotal={initial.total} initialTotalPages={initial.totalPages} locations={locations} /></ClinicShell>;
}
