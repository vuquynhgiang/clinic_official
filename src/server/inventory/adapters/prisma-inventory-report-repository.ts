import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import type { MedicineBaseUnit as PrismaMedicineBaseUnit } from "@/generated/prisma/enums";
import { clinicDateFor, dateOnlyFromDate, daysUntilExpiry, severityForDays } from "../domain/inventory-alert-command";
import { clinicDayEndUtc, clinicDayStartUtc, InventoryReportDomainError, type StockReportFilter } from "../domain/inventory-report-command";
import type { InventoryReportRepository, StockReportItem, StockReportResult } from "../application/inventory-report-service";

const unitFromPrisma: Record<PrismaMedicineBaseUnit, StockReportItem["unitBase"]> = UNIT_LABEL_BY_CODE;

type ReportStockRow = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: Date;
  lot: { id: string; lotNumber: string; expiredDate: Date | null; medicine: { id: string; name: string; unitBase: PrismaMedicineBaseUnit; active: boolean; reorderThreshold: number } };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
};

function reportStatus(row: ReportStockRow, daysUntilExpiry: number | null, lowStockMedicineIds: Set<string>): StockReportItem["status"] {
  if (!row.lot.medicine.active || !row.location.active) return "INACTIVE";
  if (daysUntilExpiry !== null && daysUntilExpiry < 0) return "EXPIRED";
  if (row.qtyOnHand === 0) return "ZERO_STOCK";
  if (lowStockMedicineIds.has(row.medicineId)) return "LOW_STOCK";
  if (daysUntilExpiry !== null && severityForDays(daysUntilExpiry)) return "EXPIRING";
  return "ACTIVE";
}

const sortValue: Record<NonNullable<StockReportFilter["sort"]>, (item: StockReportItem) => string | number | null> = {
  medicineName: (item) => item.medicineName, lotNumber: (item) => item.lotNumber, expiryDate: (item) => item.expiryDate, locationCode: (item) => item.locationCode,
  qtyOnHand: (item) => item.qtyOnHand, status: (item) => item.status, updatedAt: (item) => item.updatedAt.getTime(),
};

/** Sắp xếp toàn bộ kết quả trước khi phân trang (lọc trạng thái cũng chạy trong bộ nhớ); giá trị trống luôn xếp cuối, ổn định theo thứ tự gốc. */
function sortReportItems(items: StockReportItem[], key: NonNullable<StockReportFilter["sort"]>, dir: "asc" | "desc") {
  const read = sortValue[key];
  const sign = dir === "asc" ? 1 : -1;
  items.sort((a, b) => {
    const left = read(a), right = read(b);
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
    return (typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "vi")) * sign;
  });
}

export class PrismaInventoryReportRepository implements InventoryReportRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listStockReport(filter: StockReportFilter, now: Date): Promise<StockReportResult> {
    if (filter.locationId) {
      const location = await this.prisma.location.findUnique({ where: { id: filter.locationId }, select: { id: true, active: true } });
      if (!location || !location.active) throw new InventoryReportDomainError("VALIDATION_ERROR", "Vị trí không tồn tại hoặc đã ngừng sử dụng.");
    }
    const updatedAt: Prisma.StockByLocationWhereInput["updatedAt"] = filter.from || filter.to ? { gte: filter.from ? clinicDayStartUtc(filter.from) : undefined, lt: filter.to ? clinicDayEndUtc(filter.to) : undefined } : undefined;
    const term = filter.search?.trim();
    const where: Prisma.StockByLocationWhereInput = {
      medicineId: filter.medicineId, lotId: filter.lotId, locationId: filter.locationId, updatedAt,
      ...(term ? { OR: [{ lot: { lotNumber: { contains: term, mode: "insensitive" } } }, { lot: { medicine: { name: { contains: term, mode: "insensitive" } } } }, { location: { code: { contains: term, mode: "insensitive" } } }] } : {}),
    };
    const [rows, stockTotals] = await Promise.all([
      this.prisma.stockByLocation.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], include: { lot: { select: { id: true, lotNumber: true, expiredDate: true, medicine: { select: { id: true, name: true, unitBase: true, active: true, reorderThreshold: true } } } }, location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } } } }),
      this.prisma.stockByLocation.groupBy({ by: ["medicineId"], _sum: { qtyOnHand: true } }),
    ]);
    const stockByMedicine = new Map(stockTotals.map((item) => [item.medicineId, item._sum.qtyOnHand ?? 0]));
    const lowStockMedicineIds = new Set((rows as ReportStockRow[]).filter((row) => (stockByMedicine.get(row.medicineId) ?? 0) < row.lot.medicine.reorderThreshold).map((row) => row.medicineId));
    const items = (rows as ReportStockRow[]).map((row) => {
      const days = row.lot.expiredDate ? daysUntilExpiry(row.lot.expiredDate, now) : null;
      return { id: row.id, medicineId: row.medicineId, medicineName: row.lot.medicine.name, unitBase: unitFromPrisma[row.lot.medicine.unitBase], medicineActive: row.lot.medicine.active, lotId: row.lotId, lotNumber: row.lot.lotNumber, expiryDate: row.lot.expiredDate ? dateOnlyFromDate(row.lot.expiredDate) : null, daysUntilExpiry: days, locationId: row.locationId, locationCode: row.location.code, locationActive: row.location.active, qtyOnHand: row.qtyOnHand, status: reportStatus(row, days, lowStockMedicineIds), updatedAt: row.updatedAt } satisfies StockReportItem;
    }).filter((item) => {
      if (filter.statuses.length > 0) return filter.statuses.includes(item.status);
      if (filter.status === "ALL") return true;
      return item.status === filter.status;
    });
    if (filter.sort) sortReportItems(items, filter.sort, filter.dir);
    const selectors = await Promise.all([
      this.prisma.medicine.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unitBase: true } }),
      this.prisma.lot.findMany({ where: { medicine: { active: true } }, orderBy: [{ lotNumber: "asc" }, { id: "asc" }], select: { id: true, lotNumber: true, medicineId: true } }),
      this.prisma.location.findMany({ where: { active: true }, orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } }),
    ]);
    const totalPages = Math.max(1, Math.ceil(items.length / filter.pageSize));
    const page = Math.min(filter.page, totalPages);
    const start = (page - 1) * filter.pageSize;
    const pageItems = items.slice(start, start + filter.pageSize);
    return { clinicDate: clinicDateFor(now), generatedAt: new Date(now), filters: { medicineId: filter.medicineId, lotId: filter.lotId, location: filter.location, locationId: filter.locationId, status: filter.status, statuses: filter.statuses, search: filter.search, from: filter.from, to: filter.to }, items: pageItems, totalRows: items.length, totalQty: items.reduce((total, item) => total + item.qtyOnHand, 0), page, pageSize: filter.pageSize, totalPages, selectors: { medicines: selectors[0].map((medicine) => ({ ...medicine, unitBase: unitFromPrisma[medicine.unitBase] })), lots: selectors[1], locations: selectors[2] } };
  }
}
