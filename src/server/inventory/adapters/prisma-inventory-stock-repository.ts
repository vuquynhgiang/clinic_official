import type { PrismaClient } from "@/generated/prisma/client";
import type { MedicineBaseUnit as PrismaMedicineBaseUnit } from "@/generated/prisma/enums";
import type { InventoryCardResult, InventoryStockRepository, StockListResult, StockRecord } from "../application/inventory-stock-service";
import { InventoryStockDomainError, type StockCardFilter, type StockFilter } from "../domain/inventory-stock-command";

const unitFromPrisma: Record<PrismaMedicineBaseUnit, StockRecord["medicine"]["unitBase"]> = { BOX: "Hộp", PIECE: "Cái", BLISTER: "Vỉ" };

type StockWithRelations = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: Date;
  lot: { id: string; lotNumber: string; expiredDate: Date | null; medicine: { id: string; name: string; unitBase: PrismaMedicineBaseUnit; active: boolean } };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
};

function toStockRecord(stock: StockWithRelations): StockRecord {
  return {
    id: stock.id,
    medicineId: stock.medicineId,
    lotId: stock.lotId,
    locationId: stock.locationId,
    qtyOnHand: stock.qtyOnHand,
    updatedAt: stock.updatedAt,
    medicine: { id: stock.lot.medicine.id, name: stock.lot.medicine.name, unitBase: unitFromPrisma[stock.lot.medicine.unitBase], active: stock.lot.medicine.active },
    lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiredDate: stock.lot.expiredDate },
    location: stock.location,
    status: { medicineActive: stock.lot.medicine.active, locationActive: stock.location.active },
  };
}

function searchWhere(search: string) {
  if (!search) return undefined;
  const locationText = [
    { code: { contains: search, mode: "insensitive" as const } },
    { warehouse: { contains: search, mode: "insensitive" as const } },
    { shelfCode: { contains: search, mode: "insensitive" as const } },
  ];
  const parsedLevel = /^\d+$/.test(search) ? Number(search) : NaN;
  const level = Number.isSafeInteger(parsedLevel) ? [{ level: parsedLevel }] : [];
  return {
    OR: [
      { lot: { lotNumber: { contains: search, mode: "insensitive" as const } } },
      { lot: { medicine: { name: { contains: search, mode: "insensitive" as const } } } },
      ...locationText.map((condition) => ({ location: condition })),
      ...level.map((condition) => ({ location: condition })),
    ],
  };
}

const stockInclude = {
  lot: { select: { id: true, lotNumber: true, expiredDate: true, medicine: { select: { id: true, name: true, unitBase: true, active: true } } } },
  location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } },
} as const;

export class PrismaInventoryStockRepository implements InventoryStockRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listStock(filter: StockFilter): Promise<StockListResult> {
    const where = searchWhere(filter.search);
    const [items, total] = await Promise.all([
      this.prisma.stockByLocation.findMany({ where, include: stockInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.stockByLocation.count({ where }),
    ]);
    return { items: items.map((item) => toStockRecord(item as StockWithRelations)), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
  }

  async getStockCard(filter: StockCardFilter): Promise<InventoryCardResult> {
    const stock = await this.prisma.stockByLocation.findUnique({ where: { locationId_medicineId_lotId: { locationId: filter.locationId, medicineId: filter.medicineId, lotId: filter.lotId } }, include: stockInclude });
    if (!stock) throw new InventoryStockDomainError("NOT_FOUND", "Không tìm thấy dòng tồn kho đã chọn.");
    const where = { locationId: filter.locationId, medicineId: filter.medicineId, lotId: filter.lotId };
    const [entries, total] = await Promise.all([
      this.prisma.inventoryLedger.findMany({ where, orderBy: [{ performedAt: "desc" }, { id: "desc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize, select: { id: true, type: true, medicineId: true, lotId: true, locationId: true, qtyDelta: true, performedBy: true, performedAt: true } }),
      this.prisma.inventoryLedger.count({ where }),
    ]);
    return { stock: toStockRecord(stock as StockWithRelations), items: entries, page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
  }
}
