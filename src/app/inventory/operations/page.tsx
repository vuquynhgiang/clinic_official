import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { PrismaInventoryOperationRepository } from "@/server/inventory/adapters/prisma-inventory-operation-repository";
import { OperationManagement, type OperationStockOption } from "./operation-management";

async function loadAllStock(prisma: ReturnType<typeof getPrismaClient>) {
  const repository = new PrismaInventoryStockRepository(prisma);
  const pageSize = 100;
  const firstPage = await listStock({ view: "location", page: 1, pageSize }, repository);
  if (firstPage.totalPages === 1) return firstPage.items;
  const remainingPages = await Promise.all(
    Array.from({ length: firstPage.totalPages - 1 }, (_, index) =>
      listStock({ view: "location", page: index + 2, pageSize }, repository),
    ),
  );
  return [firstPage, ...remainingPages].flatMap((page) => page.items);
}

export default async function OperationsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const prisma = getPrismaClient();
  const [stock, locations, operations] = await Promise.all([
    loadAllStock(prisma),
    prisma.location.findMany({ where: { active: true }, orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true } }),
    new PrismaInventoryOperationRepository(prisma).listOperations(),
  ]);
  const stockOptions: OperationStockOption[] = stock
    .filter((item): item is Extract<typeof item, { scope: "location" }> => item.scope === "location" && item.qtyOnHand >= 0 && item.status.medicineActive && item.status.locationActive)
    .map((item) => ({
      id: item.id,
      locationId: item.locationId,
      medicineId: item.medicineId,
      lotId: item.lotId,
      qtyOnHand: item.qtyOnHand,
      medicine: item.medicine,
      lot: { ...item.lot, expiredDate: item.lot.expiredDate?.toISOString() ?? null },
      location: item.location,
    }));
  return <ClinicShell displayName={doctor.displayName}><OperationManagement stockOptions={stockOptions} locations={locations} initialOperations={operations.map((operation) => ({ ...operation, createdAt: operation.createdAt.toISOString() }))} /></ClinicShell>;
}
