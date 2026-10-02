import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { DispensePrescriptionRepository, DispenseResult, FefoAllocator } from "../application/dispense-prescription-service";
import type { FefoPreviewPrescription, FefoStockCandidate, FefoPreviewResult } from "../application/fefo-preview-service";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";
import { DispensePrescriptionDomainError } from "../domain/dispense-prescription-command";

const prescriptionInclude = { visit: { select: { status: true } }, lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: { select: { id: true, name: true, active: true } } } } } satisfies Prisma.PrescriptionInclude;

type PrescriptionWithRelations = Prisma.PrescriptionGetPayload<{ include: typeof prescriptionInclude }>;

function toFefoPrescription(prescription: PrescriptionWithRelations): FefoPreviewPrescription {
  return {
    id: prescription.id,
    visitId: prescription.visitId,
    visitStatus: prescription.visit.status as FefoPreviewPrescription["visitStatus"],
    status: prescription.status as FefoPreviewPrescription["status"],
    lines: prescription.lines.map((line) => ({ id: line.id, prescriptionId: line.prescriptionId, medicineId: line.medicineId, quantityBase: line.quantityBase, medicine: line.medicine })),
  };
}

export class PrismaDispensePrescriptionRepository implements DispensePrescriptionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async dispense(visitId: string, actorId: string, idempotencyKey: string, clinicDate: string, allocate: FefoAllocator): Promise<DispenseResult> {
    return this.prisma.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<Array<{ visit_status: string }>>(Prisma.sql`
        SELECT v.status::text AS visit_status
        FROM prescriptions p
        JOIN clinical_visits v ON v.id = p.visit_id
        WHERE p.visit_id = ${visitId}::uuid
        FOR UPDATE OF p, v
      `);
      if (!rows[0]) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");

      const prescription = await transaction.prescription.findUnique({ where: { visitId }, include: prescriptionInclude });
      if (!prescription) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");

      const existingRequest = await transaction.prescriptionDispenseRequest.findUnique({ where: { idempotencyKey } });
      if (existingRequest) {
        if (existingRequest.visitId !== visitId) throw new DispensePrescriptionDomainError("CONFLICT", "Khóa idempotency đã được dùng cho lượt khám khác.");
        return { prescriptionId: existingRequest.prescriptionId, visitId: existingRequest.visitId, preview: existingRequest.result as unknown as FefoPreviewResult };
      }

      const candidates = await this.loadCandidates(transaction, prescription.lines.map((line) => line.medicineId));
      const preview = allocate(toFefoPrescription(prescription), candidates);

      for (const line of preview.lines) {
        for (const [index, allocation] of line.allocations.entries()) {
          const ledgerIdempotencyKey = createHash("sha256").update(`dispense:${idempotencyKey}:${line.lineId}:${index}`).digest("hex").slice(0, 100);
          const ledgerRequestHash = createHash("sha256").update(`dispense-line:${line.lineId}:${allocation.stockId}:${allocation.quantityBase}`).digest("hex");
          await postLedgerEntryInTransaction(
            transaction,
            { type: "XUAT", locationId: allocation.locationId, medicineId: allocation.medicineId, lotId: allocation.lotId, qtyDelta: -allocation.quantityBase, idempotencyKey: ledgerIdempotencyKey, performedBy: actorId, reason: `Xuất kho theo toa thuốc, lượt khám ${visitId}` },
            ledgerRequestHash,
          );
        }
      }

      await transaction.prescription.update({ where: { id: prescription.id }, data: { status: "CONFIRMED" } });
      await transaction.prescriptionDispenseRequest.create({ data: { idempotencyKey, visitId, prescriptionId: prescription.id, clinicDate, result: preview as unknown as Prisma.InputJsonValue } });
      await transaction.auditEvent.create({ data: { actorId, action: "PRESCRIPTION_DISPENSED", objectType: "Prescription", objectId: prescription.id, metadata: { visitId, prescriptionId: prescription.id, totalAllocatedBase: preview.totalAllocatedBase } } });

      return { prescriptionId: prescription.id, visitId, preview };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async loadCandidates(transaction: Prisma.TransactionClient, medicineIds: string[]): Promise<FefoStockCandidate[]> {
    if (medicineIds.length === 0) return [];
    const stocks = await transaction.stockByLocation.findMany({ where: { medicineId: { in: [...new Set(medicineIds)] } }, include: { location: { select: { id: true, code: true, active: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true, firstReceivedDate: true, medicine: { select: { id: true, name: true, active: true } } } } } });
    return stocks.map((stock) => ({ id: stock.id, medicineId: stock.medicineId, lotId: stock.lotId, locationId: stock.locationId, qtyOnHand: stock.qtyOnHand, lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiryDate: stock.lot.expiredDate, firstReceivedDate: stock.lot.firstReceivedDate }, medicine: stock.lot.medicine, location: stock.location }));
  }
}
