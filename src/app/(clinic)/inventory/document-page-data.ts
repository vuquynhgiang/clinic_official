import { listStock } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import type { PrismaClient } from "@/generated/prisma/client";
import type { LocationOption, StockOption } from "./document-management";

export async function loadDocumentOptions(prisma: PrismaClient): Promise<{ stockOptions: StockOption[]; locations: LocationOption[] }> {
  const repository = new PrismaInventoryStockRepository(prisma);
  const first = await listStock({ view: "location", page: 1, pageSize: 100 }, repository);
  const pages = first.totalPages > 1 ? await Promise.all(Array.from({ length: first.totalPages - 1 }, (_, index) => listStock({ view: "location", page: index + 2, pageSize: 100 }, repository))) : [];
  const stockOptions = [first, ...pages].flatMap((page) => page.items).filter((item): item is Extract<typeof item, { scope: "location" }> => item.scope === "location" && item.qtyOnHand >= 0 && item.status.medicineActive && item.status.locationActive).map((item) => ({ id: item.id, locationId: item.locationId, medicineId: item.medicineId, lotId: item.lotId, qtyOnHand: item.qtyOnHand, medicine: item.medicine, lot: { ...item.lot, expiredDate: item.lot.expiredDate?.toISOString() ?? null }, location: { id: item.location.id, code: item.location.code, level: item.location.level } }));
  const locations = await prisma.location.findMany({ where: { active: true }, orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } });
  return { stockOptions, locations };
}
