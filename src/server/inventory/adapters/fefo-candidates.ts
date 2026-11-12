import type { Prisma } from "@/generated/prisma/client";
import type { FefoStockCandidate } from "../application/fefo-preview-service";

/** Các dòng tồn (thuốc, lô, vị trí) làm ứng viên phân bổ FEFO cho các thuốc cần xuất. Việc loại lô hết hạn, vị trí hoặc thuốc ngừng dùng do `allocateFefo` quyết định. */
export async function loadFefoCandidates(client: Prisma.TransactionClient, medicineIds: string[]): Promise<FefoStockCandidate[]> {
  if (medicineIds.length === 0) return [];
  const stocks = await client.stockByLocation.findMany({ where: { medicineId: { in: [...new Set(medicineIds)] } }, include: { location: { select: { id: true, code: true, active: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true, firstReceivedDate: true, medicine: { select: { id: true, name: true, active: true } } } } } });
  return stocks.map((stock) => ({ id: stock.id, medicineId: stock.medicineId, lotId: stock.lotId, locationId: stock.locationId, qtyOnHand: stock.qtyOnHand, lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiryDate: stock.lot.expiredDate, firstReceivedDate: stock.lot.firstReceivedDate }, medicine: stock.lot.medicine, location: stock.location }));
}
