import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { postLedgerEntryInTransaction } from "@/server/inventory/adapters/prisma-inventory-repository";

/**
 * Dựng trạng thái "phiếu đã hoàn thành theo quy trình cũ" cho test hoàn kho: kho đã bị trừ lúc hoàn thành, kết quả phân bổ lưu ở prescription_dispense_requests
 * và toa tính tiền cùng phiếu khám. Phiếu khám phải đã hoàn thành bằng route (quy trình mới, không trừ kho) trước khi gọi hàm này.
 */
export async function legacyDeduct(prisma: PrismaClient, visitId: string, actorId: string, items: Array<{ stockId: string; quantity: number }>) {
  const prescription = await prisma.prescription.findUniqueOrThrow({ where: { visitId } });
  const lines: Array<{ medicineId: string; medicineName: string; allocations: Array<{ medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; quantityBase: number }> }> = [];
  for (const item of items) {
    const stock = await prisma.stockByLocation.findUniqueOrThrow({ where: { id: item.stockId }, include: { lot: { include: { medicine: true } }, location: true } });
    await prisma.$transaction(async (transaction) => {
      const key = createHash("sha256").update(`legacy:${visitId}:${item.stockId}`).digest("hex").slice(0, 100);
      await postLedgerEntryInTransaction(transaction, { type: "XUAT", locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, qtyDelta: -item.quantity, idempotencyKey: key, performedBy: actorId, reason: `Xuất kho theo toa thuốc, lượt khám ${visitId}` }, createHash("sha256").update(key).digest("hex"));
    });
    let entry = lines.find((line) => line.medicineId === stock.medicineId);
    if (!entry) { entry = { medicineId: stock.medicineId, medicineName: stock.lot.medicine.name, allocations: [] }; lines.push(entry); }
    entry.allocations.push({ medicineId: stock.medicineId, lotId: stock.lotId, lotNumber: stock.lot.lotNumber, expiryDate: stock.lot.expiredDate?.toISOString().slice(0, 10) ?? null, locationId: stock.locationId, locationCode: stock.location.code, quantityBase: item.quantity });
  }
  await prisma.prescriptionDispenseRequest.create({ data: { idempotencyKey: `legacy-${visitId}`, visitId, prescriptionId: prescription.id, clinicDate: new Date().toISOString().slice(0, 10), result: { lines } } });
  await prisma.prescription.update({ where: { id: prescription.id }, data: { billedWithVisit: true } });
}
