import type { PrismaClient } from "@/generated/prisma/client";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import type { InventoryAlertSeverity as PrismaInventoryAlertSeverity, MedicineBaseUnit as PrismaMedicineBaseUnit } from "@/generated/prisma/enums";
import { clinicDateFor, dateOnlyFromDate, daysUntilExpiry, alertSeverityLabel, severityForDays, InventoryAlertDomainError, type InventoryAlertSeverity } from "../domain/inventory-alert-command";
import type { ExpiryAlert, InventoryAlertRepository, InventoryAlertResult, LowStockAlert } from "../application/inventory-alert-service";

const unitFromPrisma: Record<PrismaMedicineBaseUnit, ExpiryAlert["unitBase"]> = UNIT_LABEL_BY_CODE;

type StockExpiryRow = {
  lotId: string;
  medicineId: string;
  qtyOnHand: number;
  location: { id: string; code: string };
  locations: Array<{ id: string; code: string; qtyOnHand: number }>;
  lot: { id: string; lotNumber: string; expiredDate: Date | null; medicine: { id: string; name: string; unitBase: PrismaMedicineBaseUnit } };
};

function toPrismaSeverity(severity: InventoryAlertSeverity): PrismaInventoryAlertSeverity {
  return severity as PrismaInventoryAlertSeverity;
}

export class PrismaInventoryAlertRepository implements InventoryAlertRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listAlerts(doctorId: string, now: Date): Promise<InventoryAlertResult> {
    const generatedAt = new Date(now);
    const stockRows = await this.prisma.stockByLocation.findMany({
      where: { qtyOnHand: { gt: 0 }, lot: { expiredDate: { not: null } } },
      select: { lotId: true, medicineId: true, qtyOnHand: true, location: { select: { id: true, code: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true, medicine: { select: { id: true, name: true, unitBase: true } } } } },
    });
    const groupedLots = new Map<string, StockExpiryRow>();
    for (const row of stockRows as StockExpiryRow[]) {
      const existing = groupedLots.get(row.lotId);
      if (existing) {
        existing.qtyOnHand += row.qtyOnHand;
        existing.locations.push({ id: row.location.id, code: row.location.code, qtyOnHand: row.qtyOnHand });
      } else groupedLots.set(row.lotId, { ...row, locations: [{ id: row.location.id, code: row.location.code, qtyOnHand: row.qtyOnHand }] });
    }
    const lotsWithSeverity = [...groupedLots.values()].flatMap((row) => {
      if (!row.lot.expiredDate) return [];
      const days = daysUntilExpiry(row.lot.expiredDate, now);
      const severity = severityForDays(days);
      return severity ? [{ row, days, severity }] : [];
    });
    const acknowledgements = lotsWithSeverity.length ? await this.prisma.inventoryAlertAcknowledgement.findMany({ where: { doctorId, lotId: { in: lotsWithSeverity.map(({ row }) => row.lotId) }, severity: { in: lotsWithSeverity.map(({ severity }) => toPrismaSeverity(severity)) } }, select: { lotId: true, severity: true } }) : [];
    const acknowledgementKeys = new Set(acknowledgements.map((item) => `${item.lotId}:${item.severity}`));
    const expiryAlerts: ExpiryAlert[] = lotsWithSeverity.map(({ row, days, severity }) => ({
      kind: "EXPIRY" as const,
      id: row.lotId,
      medicineId: row.medicineId,
      medicineName: row.lot.medicine.name,
      unitBase: unitFromPrisma[row.lot.medicine.unitBase],
      lotId: row.lotId,
      lotNumber: row.lot.lotNumber,
      expiryDate: dateOnlyFromDate(row.lot.expiredDate!),
      daysUntilExpiry: days,
      severity,
      severityLabel: alertSeverityLabel[severity],
      qtyOnHand: row.qtyOnHand,
      locations: row.locations,
      acknowledged: acknowledgementKeys.has(`${row.lotId}:${severity}`),
    })).sort((left, right) => left.daysUntilExpiry - right.daysUntilExpiry || left.lotNumber.localeCompare(right.lotNumber, "vi"));

    const medicines = await this.prisma.medicine.findMany({ where: { reorderThreshold: { gt: 0 } }, select: { id: true, name: true, unitBase: true, reorderThreshold: true, active: true } });
    const stockTotals = await this.prisma.stockByLocation.groupBy({ by: ["medicineId"], _sum: { qtyOnHand: true } });
    const stockByMedicine = new Map(stockTotals.map((item) => [item.medicineId, item._sum.qtyOnHand ?? 0]));
    const lowStockAlerts: LowStockAlert[] = medicines
      .map((medicine) => ({ kind: "LOW_STOCK" as const, id: medicine.id, medicineId: medicine.id, medicineName: medicine.name, unitBase: unitFromPrisma[medicine.unitBase], qtyOnHand: stockByMedicine.get(medicine.id) ?? 0, reorderThreshold: medicine.reorderThreshold, medicineActive: medicine.active }))
      .filter((item) => item.qtyOnHand < item.reorderThreshold)
      .sort((left, right) => left.qtyOnHand - right.qtyOnHand || left.medicineName.localeCompare(right.medicineName, "vi"));
    return { clinicDate: clinicDateFor(now), generatedAt, expiryAlerts, lowStockAlerts, total: expiryAlerts.length + lowStockAlerts.length };
  }

  async acknowledgeAlert(input: { doctorId: string; lotId: string; severity: InventoryAlertSeverity; acknowledgedAt: Date }) {
    const lot = await this.prisma.lot.findUnique({ where: { id: input.lotId }, select: { id: true, expiredDate: true, stockRows: { where: { qtyOnHand: { gt: 0 } }, select: { qtyOnHand: true } } } });
    if (!lot) throw new InventoryAlertDomainError("NOT_FOUND", "Không tìm thấy lô thuốc.");
    const qtyOnHand = lot.stockRows.reduce((total, row) => total + row.qtyOnHand, 0);
    const currentSeverity = lot.expiredDate ? severityForDays(daysUntilExpiry(lot.expiredDate, input.acknowledgedAt)) : null;
    if (qtyOnHand <= 0 || !currentSeverity || currentSeverity !== input.severity) throw new InventoryAlertDomainError("VALIDATION_ERROR", "Lô không có mức cảnh báo hạn dùng hiện tại để đánh dấu.");
    const acknowledgement = await this.prisma.inventoryAlertAcknowledgement.upsert({
      where: { doctorId_lotId_severity: { doctorId: input.doctorId, lotId: input.lotId, severity: toPrismaSeverity(input.severity) } },
      create: { doctorId: input.doctorId, lotId: input.lotId, severity: toPrismaSeverity(input.severity), acknowledgedAt: input.acknowledgedAt },
      update: { acknowledgedAt: input.acknowledgedAt },
      select: { lotId: true, severity: true, acknowledgedAt: true },
    });
    return { lotId: acknowledgement.lotId, severity: acknowledgement.severity as InventoryAlertSeverity, acknowledgedAt: acknowledgement.acknowledgedAt };
  }
}
