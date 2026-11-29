import type { PrismaClient } from "@/generated/prisma/client";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import type { MedicineBaseUnit as PrismaMedicineBaseUnit } from "@/generated/prisma/enums";
import type { InventoryCardEntry, InventoryCardResult, InventoryStockRepository, ProductStockRecord, StockListResult, StockRecord } from "../application/inventory-stock-service";
import { InventoryStockDomainError, type StockCardFilter, type StockFilter } from "../domain/inventory-stock-command";
import { clinicDateFor, dateOnlyFromDate } from "../domain/inventory-alert-command";

const unitFromPrisma: Record<PrismaMedicineBaseUnit, StockRecord["medicine"]["unitBase"]> = UNIT_LABEL_BY_CODE;

type StockWithRelations = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: Date;
  lot: { id: string; lotNumber: string; expiredDate: Date | null; medicine: { id: string; code: string; barcode: string | null; name: string; unitBase: PrismaMedicineBaseUnit; active: boolean; imageKey: string | null } };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
};

function toStockRecord(stock: StockWithRelations): StockRecord {
  return {
    scope: "location",
    id: stock.id,
    medicineId: stock.medicineId,
    lotId: stock.lotId,
    locationId: stock.locationId,
    qtyOnHand: stock.qtyOnHand,
    updatedAt: stock.updatedAt,
    medicine: { id: stock.lot.medicine.id, code: stock.lot.medicine.code, barcode: stock.lot.medicine.barcode, name: stock.lot.medicine.name, unitBase: unitFromPrisma[stock.lot.medicine.unitBase], active: stock.lot.medicine.active, imageKey: stock.lot.medicine.imageKey },
    lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiredDate: stock.lot.expiredDate },
    location: stock.location,
    status: { medicineActive: stock.lot.medicine.active, locationActive: stock.location.active },
  };
}

type ProductWithMedicine = {
  medicineId: string;
  _sum: { qtyOnHand: number | null };
  _max: { updatedAt: Date | null };
};

function toProductStockRecord(group: ProductWithMedicine, medicine: { id: string; code: string; barcode: string | null; name: string; unitBase: PrismaMedicineBaseUnit; active: boolean; imageKey: string | null }, usableQtyOnHand: number): ProductStockRecord {
  return {
    scope: "product",
    id: medicine.id,
    medicineId: medicine.id,
    qtyOnHand: group._sum.qtyOnHand ?? 0,
    usableQtyOnHand,
    updatedAt: group._max.updatedAt ?? new Date(0),
    medicine: { id: medicine.id, code: medicine.code, barcode: medicine.barcode, name: medicine.name, unitBase: unitFromPrisma[medicine.unitBase], active: medicine.active, imageKey: medicine.imageKey },
    status: { medicineActive: medicine.active },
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
  lot: { select: { id: true, lotNumber: true, expiredDate: true, medicine: { select: { id: true, code: true, barcode: true, name: true, unitBase: true, active: true, imageKey: true } } } },
  location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } },
} as const;

export class PrismaInventoryStockRepository implements InventoryStockRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listStock(filter: StockFilter): Promise<StockListResult> {
    if (filter.view === "product") return this.listProductStock(filter);
    const where = searchWhere(filter.search);
    const scopedWhere = { ...where, medicineId: filter.medicineId, lotId: filter.lotId, locationId: filter.locationId };
    const [items, total] = await Promise.all([
      this.prisma.stockByLocation.findMany({ where: scopedWhere, include: stockInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.stockByLocation.count({ where: scopedWhere }),
    ]);
    return { items: items.map((item) => toStockRecord(item as StockWithRelations)), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)), view: "location" };
  }

  private async listProductStock(filter: StockFilter): Promise<StockListResult> {
    const matchingMedicines = filter.medicineId ? [{ id: filter.medicineId }] : filter.search ? await this.prisma.medicine.findMany({ where: { name: { contains: filter.search, mode: "insensitive" } }, select: { id: true } }) : null;
    const where = matchingMedicines ? { medicineId: { in: matchingMedicines.map((medicine) => medicine.id) } } : undefined;
    const groups = await this.prisma.stockByLocation.groupBy({ by: ["medicineId"], where, _sum: { qtyOnHand: true }, _max: { updatedAt: true } });
    if (groups.length === 0) return { items: [], page: filter.page, pageSize: filter.pageSize, total: 0, totalPages: 1, view: "product" };
    const medicines = await this.prisma.medicine.findMany({ where: { id: { in: groups.map((group) => group.medicineId) } }, select: { id: true, code: true, barcode: true, name: true, unitBase: true, active: true, imageKey: true } });
    const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
    const sorted = groups
      .map((group) => ({ group: group as ProductWithMedicine, medicine: medicineById.get(group.medicineId) }))
      .filter((item): item is { group: ProductWithMedicine; medicine: (typeof medicines)[number] } => Boolean(item.medicine))
      .sort((left, right) => left.medicine.name.localeCompare(right.medicine.name, "vi"));
    const pageItems = sorted.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize);

    const clinicDate = clinicDateFor();
    const usableRows = pageItems.length > 0 ? await this.prisma.stockByLocation.findMany({
      where: { medicineId: { in: pageItems.map((item) => item.medicine.id) }, qtyOnHand: { gt: 0 }, location: { active: true }, lot: { medicine: { active: true } } },
      select: { medicineId: true, qtyOnHand: true, lot: { select: { expiredDate: true } } },
    }) : [];
    const usableByMedicineId = new Map<string, number>();
    for (const row of usableRows) {
      if (!row.lot.expiredDate || dateOnlyFromDate(row.lot.expiredDate) <= clinicDate) continue;
      usableByMedicineId.set(row.medicineId, (usableByMedicineId.get(row.medicineId) ?? 0) + row.qtyOnHand);
    }

    const items = pageItems.map(({ group, medicine }) => toProductStockRecord(group, medicine, usableByMedicineId.get(medicine.id) ?? 0));
    return { items, page: filter.page, pageSize: filter.pageSize, total: sorted.length, totalPages: Math.max(1, Math.ceil(sorted.length / filter.pageSize)), view: "product" };
  }

  async getStockCard(filter: StockCardFilter): Promise<InventoryCardResult> {
    const productCard = !filter.lotId && !filter.locationId;
    const stock = productCard ? null : await this.prisma.stockByLocation.findUnique({ where: { locationId_medicineId_lotId: { locationId: filter.locationId!, medicineId: filter.medicineId, lotId: filter.lotId! } }, include: stockInclude });
    if (!productCard && !stock) throw new InventoryStockDomainError("NOT_FOUND", "Không tìm thấy dòng tồn kho đã chọn.");
    const where = productCard ? { medicineId: filter.medicineId } : { locationId: filter.locationId!, medicineId: filter.medicineId, lotId: filter.lotId! };
    const [entries, total] = await Promise.all([
      this.prisma.inventoryLedger.findMany({ where, orderBy: [{ performedAt: "desc" }, { id: "desc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize, include: { lot: { select: { id: true, lotNumber: true, expiredDate: true } }, location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } } } }),
      this.prisma.inventoryLedger.count({ where }),
    ]);
    const performedByIds = entries.map((entry) => entry.performedBy).filter((value) => UUID_PATTERN.test(value));
    const actors = performedByIds.length ? await this.prisma.doctorAccount.findMany({ where: { id: { in: performedByIds } }, select: { id: true, displayName: true } }) : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.displayName]));
    const items: InventoryCardEntry[] = entries.map((entry) => ({ id: entry.id, type: entry.type as InventoryCardEntry["type"], medicineId: entry.medicineId, lotId: entry.lotId, locationId: entry.locationId, qtyDelta: entry.qtyDelta, reason: entry.reason, isReversal: entry.isReversal, performedBy: actorNames.get(entry.performedBy) ?? entry.performedBy, performedAt: entry.performedAt, lot: entry.lot, location: entry.location }));
    if (productCard) {
      const medicine = await this.prisma.medicine.findUnique({ where: { id: filter.medicineId }, select: { id: true, code: true, barcode: true, name: true, unitBase: true, active: true, imageKey: true } });
      if (!medicine) throw new InventoryStockDomainError("NOT_FOUND", "Không tìm thấy thuốc đã chọn.");
      const aggregate = await this.prisma.stockByLocation.aggregate({ where: { medicineId: filter.medicineId }, _sum: { qtyOnHand: true }, _max: { updatedAt: true } });
      const totalQtyOnHand = aggregate._sum.qtyOnHand ?? 0;
      const product: ProductStockRecord = { scope: "product", id: medicine.id, medicineId: medicine.id, qtyOnHand: totalQtyOnHand, usableQtyOnHand: totalQtyOnHand, updatedAt: aggregate._max.updatedAt ?? new Date(0), medicine: { id: medicine.id, code: medicine.code, barcode: medicine.barcode, name: medicine.name, unitBase: unitFromPrisma[medicine.unitBase], active: medicine.active, imageKey: medicine.imageKey }, status: { medicineActive: medicine.active } };
      return { scope: "product", stock: product, items, page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
    }
    return { scope: "location", stock: toStockRecord(stock as StockWithRelations), items, page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
