import type { PrismaClient } from "@/generated/prisma/client";
import { clinicDayEndUtc, clinicDayStartUtc } from "@/server/inventory/domain/inventory-report-command";

export type DailyMovement = {
  date: string;
  byType: { type: string; movements: number; qtyIn: number; qtyOut: number }[];
  totalIn: number;
  totalOut: number;
  stockOnHand: number;
};

/** Tổng hợp biến động ledger trong một ngày nghiệp vụ (theo giờ phòng khám) và tổng tồn hiện tại. Chỉ đọc. */
export async function readDailyMovement(prisma: PrismaClient, date: string): Promise<DailyMovement> {
  const start = clinicDayStartUtc(date);
  const end = clinicDayEndUtc(date);
  const rows = await prisma.inventoryLedger.findMany({ where: { performedAt: { gte: start, lt: end } }, select: { type: true, qtyDelta: true } });
  const grouped = new Map<string, { movements: number; qtyIn: number; qtyOut: number }>();
  for (const row of rows) {
    const entry = grouped.get(row.type) ?? { movements: 0, qtyIn: 0, qtyOut: 0 };
    entry.movements += 1;
    if (row.qtyDelta > 0) entry.qtyIn += row.qtyDelta; else entry.qtyOut += -row.qtyDelta;
    grouped.set(row.type, entry);
  }
  const byType = [...grouped.entries()].map(([type, value]) => ({ type, ...value })).sort((a, b) => a.type.localeCompare(b.type));
  const stock = await prisma.stockByLocation.aggregate({ _sum: { qtyOnHand: true } });
  return {
    date,
    byType,
    totalIn: byType.reduce((sum, row) => sum + row.qtyIn, 0),
    totalOut: byType.reduce((sum, row) => sum + row.qtyOut, 0),
    stockOnHand: stock._sum.qtyOnHand ?? 0,
  };
}
