import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { FefoPreviewPrescription, FefoPreviewRepository, FefoStockCandidate } from "../application/fefo-preview-service";

const prescriptionInclude = { visit: { select: { status: true } }, lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: { select: { id: true, name: true, active: true } } } } } satisfies Prisma.PrescriptionInclude;

export class PrismaFefoPreviewRepository implements FefoPreviewRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPrescriptionForPreview(visitId: string) {
    const prescription = await this.prisma.prescription.findUnique({ where: { visitId }, include: prescriptionInclude });
    if (!prescription) return null;
    return {
      id: prescription.id,
      visitId: prescription.visitId,
      visitStatus: prescription.visit.status as FefoPreviewPrescription["visitStatus"],
      status: prescription.status as FefoPreviewPrescription["status"],
      // Dòng mua ngoài không trừ kho nên không đưa vào xem trước/phân bổ lô.
      lines: prescription.lines.filter((line) => !line.externalPurchase).map((line) => ({ id: line.id, prescriptionId: line.prescriptionId, medicineId: line.medicineId, quantityBase: line.quantityBase, medicine: line.medicine })),
    };
  }

  async listStockCandidates(medicineIds: string[]): Promise<FefoStockCandidate[]> {
    if (medicineIds.length === 0) return [];
    const stocks = await this.prisma.stockByLocation.findMany({ where: { medicineId: { in: medicineIds } }, include: { location: { select: { id: true, code: true, active: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true, firstReceivedDate: true, medicine: { select: { id: true, name: true, active: true } } } } } });
    return stocks.map((stock) => ({ id: stock.id, medicineId: stock.medicineId, lotId: stock.lotId, locationId: stock.locationId, qtyOnHand: stock.qtyOnHand, lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiryDate: stock.lot.expiredDate, firstReceivedDate: stock.lot.firstReceivedDate }, medicine: stock.lot.medicine, location: stock.location }));
  }
}
