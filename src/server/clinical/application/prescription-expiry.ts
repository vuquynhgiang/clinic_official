import type { PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { clinicToday } from "@/shared/clinic-date";
import { EXPIRY_NEAR_DAYS, type MedicineExpiryStatus } from "@/shared/prescription-expiry";

/**
 * Thuốc có lô còn tồn đã quá hạn hoặc sắp hết hạn (≤ EXPIRY_NEAR_DAYS ngày) thì khi kê toa phải tích "Mua ngoài":
 * phòng khám không bán thuốc đó cho lượt khám này. Xét MỌI lô còn tồn (qty_on_hand > 0) ở mọi vị trí, kể cả khi thuốc
 * còn lô khác hạn xa (quyết định của chủ phòng khám, 29/11/2026). Tính lúc đọc, không lưu: nhập lô mới hoặc xuất hết lô
 * gần hạn thì trạng thái tự đổi.
 */
export class PrescriptionExpiryError extends createDomainErrorClass<"VALIDATION_ERROR">("PrescriptionExpiryError") {}

type Db = Pick<PrismaClient, "stockByLocation">;

export async function medicineExpiryStatuses(prisma: Db, medicineIds?: string[], today: string = clinicToday()): Promise<Map<string, { status: MedicineExpiryStatus; nearestExpiry: string }>> {
  const limit = new Date(`${today}T00:00:00.000Z`);
  limit.setUTCDate(limit.getUTCDate() + EXPIRY_NEAR_DAYS);
  const rows = await prisma.stockByLocation.findMany({
    where: { qtyOnHand: { gt: 0 }, ...(medicineIds ? { medicineId: { in: medicineIds } } : {}), lot: { expiredDate: { not: null, lte: limit } } },
    select: { medicineId: true, lot: { select: { expiredDate: true } } },
  });
  const result = new Map<string, { status: MedicineExpiryStatus; nearestExpiry: string }>();
  for (const row of rows) {
    const expiry = row.lot.expiredDate!.toISOString().slice(0, 10);
    const current = result.get(row.medicineId);
    const nearestExpiry = current && current.nearestExpiry < expiry ? current.nearestExpiry : expiry;
    // Lô hết hạn sớm nhất quyết định màu: còn lô quá hạn thì đỏ, không thì vàng.
    result.set(row.medicineId, { status: nearestExpiry < today ? "EXPIRED" : "EXPIRING", nearestExpiry });
  }
  return result;
}

/** Chặn lưu/hoàn thành phiếu khám khi toa còn dòng thuốc có lô quá hạn/sắp hết hạn mà chưa tích "Mua ngoài". */
export async function assertExpiringMedicinesBoughtOutside(prisma: Pick<PrismaClient, "stockByLocation" | "prescriptionLine">, visitId: string, today: string = clinicToday()): Promise<void> {
  const lines = await prisma.prescriptionLine.findMany({
    where: { prescription: { visitId }, externalPurchase: false },
    select: { medicineId: true, medicine: { select: { name: true } } },
  });
  if (lines.length === 0) return;
  const flagged = await medicineExpiryStatuses(prisma, lines.map((line) => line.medicineId), today);
  const names = [...new Set(lines.filter((line) => flagged.has(line.medicineId)).map((line) => line.medicine.name))];
  if (names.length > 0) {
    throw new PrescriptionExpiryError("VALIDATION_ERROR", `Thuốc có lô quá hạn hoặc sắp hết hạn phải tích "Mua ngoài": ${names.join(", ")}.`, { medicines: names });
  }
}
