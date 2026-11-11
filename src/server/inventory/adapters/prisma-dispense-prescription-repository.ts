import { createHash } from "node:crypto";
import { clinicToday } from "@/shared/clinic-date";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { CancelVisitResult, DispensePrescriptionRepository, DispenseResult, FefoAllocator, StockDeduction, VisitStockRepository } from "../application/dispense-prescription-service";
import type { FefoPreviewPrescription, FefoStockCandidate, FefoPreviewResult } from "../application/fefo-preview-service";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";
import { issueNationalPrescriptionCodes, voidNationalPrescriptionCodes } from "@/server/integrations/national-rx/prescription-codes";
import { DispensePrescriptionDomainError } from "../domain/dispense-prescription-command";

const prescriptionInclude = { visit: { select: { status: true } }, lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: { select: { id: true, name: true, active: true, prescriptionGroup: true } } } } } satisfies Prisma.PrescriptionInclude;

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

type AllocationJson = { medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; quantityBase: number };
type RequestResultJson = { cancelled?: boolean; reopened?: boolean; reverted?: boolean; lines?: Array<{ medicineId: string; medicineName: string; allocations?: AllocationJson[] }> };

/**
 * Gom các lô/vị trí đang bị trừ từ kết quả phân bổ của các lần hoàn thành. Bỏ qua bản ghi hủy/mở lại và các lần
 * hoàn thành đã được hoàn kho (`reverted`) để không hoàn kho hai lần khi phiếu được mở lại nhiều lần.
 */
function deductionsFromRequests(results: unknown[]): StockDeduction[] {
  const merged = new Map<string, StockDeduction>();
  for (const raw of results) {
    const result = raw as RequestResultJson | null;
    if (!result || result.cancelled || result.reopened || result.reverted) continue;
    for (const line of result.lines ?? []) {
      for (const allocation of line.allocations ?? []) {
        if (!(allocation.quantityBase > 0)) continue;
        const key = `${allocation.locationId}:${allocation.medicineId}:${allocation.lotId}`;
        const existing = merged.get(key);
        if (existing) existing.quantityBase += allocation.quantityBase;
        else merged.set(key, { medicineId: allocation.medicineId, medicineName: line.medicineName, locationId: allocation.locationId, locationCode: allocation.locationCode, lotId: allocation.lotId, lotNumber: allocation.lotNumber, expiryDate: allocation.expiryDate, quantityBase: allocation.quantityBase });
      }
    }
  }
  return [...merged.values()];
}

export class PrismaDispensePrescriptionRepository implements DispensePrescriptionRepository, VisitStockRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async completeVisit(visitId: string, actorId: string, idempotencyKey: string, clinicDate: string, allocate: FefoAllocator): Promise<DispenseResult> {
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
        const stored = existingRequest.result as unknown as RequestResultJson;
        // Lần hoàn thành này đã được hoàn kho khi mở lại/hủy phiếu: không trả lại kết quả cũ như thể kho còn đang bị trừ.
        if (stored.reverted || stored.cancelled || stored.reopened) throw new DispensePrescriptionDomainError("CONFLICT", "Yêu cầu hoàn thành này đã bị hoàn kho khi phiếu được mở lại hoặc hủy. Hãy hoàn thành lại.");
        return { prescriptionId: existingRequest.prescriptionId, visitId: existingRequest.visitId, preview: existingRequest.result as unknown as FefoPreviewResult };
      }
      if (rows[0].visit_status !== "DRAFT") throw new DispensePrescriptionDomainError("CONFLICT", "Chỉ lượt khám nháp mới được hoàn thành.");
      // Còn chỉ định cận lâm sàng chưa có kết quả thì chưa hoàn thành được (đã hủy hoặc đã có kết quả thì qua). Chỉ định cũng khóa dòng lượt khám nên không chen vào giữa chừng.
      const openOrders = await transaction.paraclinicalOrder.count({ where: { visitId, status: { in: ["ORDERED", "IN_PROGRESS"] } } });
      if (openOrders > 0) throw new DispensePrescriptionDomainError("CONFLICT", `Còn ${openOrders} chỉ định cận lâm sàng chưa có kết quả. Hãy ghi kết quả hoặc hủy chỉ định trước khi hoàn thành phiếu.`);

      // Dòng mua ngoài nằm trong toa nhưng không trừ kho. Toa đã CONFIRMED từ trước (đã trừ kho theo quy trình cũ)
      // chỉ cần chốt phiếu, tuyệt đối không trừ lần hai.
      const stockLines = prescription.lines.filter((line) => !line.externalPurchase);
      const alreadyDispensed = prescription.status === "CONFIRMED";
      let preview: FefoPreviewResult = { prescriptionId: prescription.id, visitId, clinicDate, totalRequestedBase: 0, totalAllocatedBase: 0, shortageBase: 0, fullyAvailable: true, lines: [] };

      if (!alreadyDispensed && stockLines.length > 0) {
        const candidates = await this.loadCandidates(transaction, stockLines.map((line) => line.medicineId));
        preview = allocate(toFefoPrescription({ ...prescription, lines: stockLines }), candidates);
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
      }

      if (!alreadyDispensed) await transaction.prescription.update({ where: { id: prescription.id }, data: { status: "CONFIRMED" } });
      const completed = await transaction.visit.updateMany({ where: { id: visitId, status: "DRAFT" }, data: { status: "CONFIRMED" } });
      if (completed.count !== 1) throw new DispensePrescriptionDomainError("CONFLICT", "Lượt khám không còn ở trạng thái nháp để hoàn thành.");
      await transaction.prescriptionDispenseRequest.create({ data: { idempotencyKey, visitId, prescriptionId: prescription.id, clinicDate, result: preview as unknown as Prisma.InputJsonValue } });
      const nationalCodes = await issueNationalPrescriptionCodes(transaction, prescription.id, prescription.lines);
      if (nationalCodes.length > 0) await transaction.auditEvent.create({ data: { actorId, action: "NATIONAL_PRESCRIPTION_CODES_ISSUED", objectType: "Prescription", objectId: prescription.id, metadata: { visitId, prescriptionId: prescription.id, codes: nationalCodes } } });
      await transaction.auditEvent.create({ data: { actorId, action: "VISIT_COMPLETED", objectType: "Visit", objectId: visitId, metadata: { visitId, prescriptionId: prescription.id, totalAllocatedBase: preview.totalAllocatedBase, stockLineCount: stockLines.length, externalLineCount: prescription.lines.length - stockLines.length, stockAlreadyDeducted: alreadyDispensed } } });
      if (preview.totalAllocatedBase > 0) {
        await transaction.auditEvent.create({ data: { actorId, action: "PRESCRIPTION_DISPENSED", objectType: "Prescription", objectId: prescription.id, metadata: { visitId, prescriptionId: prescription.id, totalAllocatedBase: preview.totalAllocatedBase } } });
      }

      return { prescriptionId: prescription.id, visitId, preview };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listStockDeductions(visitId: string) {
    const visit = await this.prisma.visit.findUnique({ where: { id: visitId }, select: { id: true } });
    if (!visit) return null;
    const requests = await this.prisma.prescriptionDispenseRequest.findMany({ where: { visitId }, select: { result: true }, orderBy: { createdAt: "asc" } });
    const results = requests.map((request) => request.result);
    const restored = results.some((result) => (result as RequestResultJson | null)?.cancelled === true);
    return { items: restored ? [] : deductionsFromRequests(results), restored };
  }

  async cancelVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult> {
    return this.revertCompletion(visitId, actorId, idempotencyKey, reason, "CANCEL");
  }

  async reopenVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult> {
    return this.revertCompletion(visitId, actorId, idempotencyKey, reason, "REOPEN");
  }

  /** Hoàn kho cho phiếu đã hoàn thành rồi hoặc hủy hẳn (CANCEL) hoặc mở lại để sửa (REOPEN), trong một giao dịch. */
  private async revertCompletion(visitId: string, actorId: string, idempotencyKey: string, reason: string, mode: "CANCEL" | "REOPEN"): Promise<CancelVisitResult> {
    return this.prisma.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<Array<{ visit_status: string; visit_code: string | null }>>(Prisma.sql`
        SELECT v.status::text AS visit_status, v.visit_code AS visit_code
        FROM prescriptions p
        JOIN clinical_visits v ON v.id = p.visit_id
        WHERE p.visit_id = ${visitId}::uuid
        FOR UPDATE OF p, v
      `);
      if (!rows[0]) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
      const prescription = await transaction.prescription.findUnique({ where: { visitId }, select: { id: true } });
      if (!prescription) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");

      const existingRequest = await transaction.prescriptionDispenseRequest.findUnique({ where: { idempotencyKey } });
      if (existingRequest) {
        if (existingRequest.visitId !== visitId) throw new DispensePrescriptionDomainError("CONFLICT", "Khóa idempotency đã được dùng cho lượt khám khác.");
        const stored = existingRequest.result as unknown as RequestResultJson & { reason: string; totalRestoredBase: number; restored: StockDeduction[] };
        const sameMode = mode === "CANCEL" ? stored.cancelled === true : stored.reopened === true;
        if (!sameMode) throw new DispensePrescriptionDomainError("CONFLICT", "Khóa idempotency đã được dùng cho thao tác khác.");
        return { visitId, prescriptionId: existingRequest.prescriptionId, reason: stored.reason, totalRestoredBase: stored.totalRestoredBase, restored: stored.restored };
      }
      if (rows[0].visit_status === "CANCELLED") throw new DispensePrescriptionDomainError("CONFLICT", "Lượt khám này đã được hủy trước đó.");
      if (rows[0].visit_status !== "CONFIRMED") throw new DispensePrescriptionDomainError("CONFLICT", "Chỉ lượt khám đã hoàn thành mới hủy hoặc mở lại được.");
      // Đã thu tiền thì phải hủy khoản thu trước: sửa phiếu làm đổi số tiền phải thu mà tiền đã nhận thì không tự đổi theo.
      if (await transaction.visitPayment.findFirst({ where: { visitId, status: "PAID" }, select: { id: true } })) throw new DispensePrescriptionDomainError("CONFLICT", "Lượt khám này đã thu tiền. Hãy hủy khoản thu trước khi mở lại hoặc hủy phiếu.");

      const requests = await transaction.prescriptionDispenseRequest.findMany({ where: { visitId }, select: { idempotencyKey: true, result: true }, orderBy: { createdAt: "asc" } });
      const restored = deductionsFromRequests(requests.map((request) => request.result));
      const label = rows[0].visit_code ?? visitId;
      const action = mode === "CANCEL" ? "hủy phiếu khám" : "mở lại phiếu khám để chỉnh sửa";
      const ledgerReason = `Hoàn kho do ${action} ${label}: ${reason}`.slice(0, 2000);

      for (const [index, item] of restored.entries()) {
        const ledgerKey = createHash("sha256").update(`visit-${mode.toLowerCase()}:${idempotencyKey}:${index}:${item.locationId}:${item.lotId}`).digest("hex").slice(0, 100);
        const ledgerHash = createHash("sha256").update(`visit-${mode.toLowerCase()}-line:${visitId}:${item.locationId}:${item.lotId}:${item.quantityBase}`).digest("hex");
        // Cố ý KHÔNG chặn theo vị trí/thuốc đã ngừng dùng (giống bước reverse của Correction): hoàn kho sửa sai một giao dịch
        // cũ không nên bị chặn bởi trạng thái hiện tại của vị trí hay thuốc.
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "stock_by_location" ("id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at")
          VALUES (gen_random_uuid(), ${item.locationId}::uuid, ${item.medicineId}::uuid, ${item.lotId}::uuid, 0, CURRENT_TIMESTAMP)
          ON CONFLICT ("location_id", "medicine_id", "lot_id") DO NOTHING
        `);
        await transaction.$executeRaw(Prisma.sql`
          UPDATE "stock_by_location" SET "qty_on_hand" = "qty_on_hand" + ${item.quantityBase}, "updated_at" = CURRENT_TIMESTAMP
          WHERE "location_id" = ${item.locationId}::uuid AND "medicine_id" = ${item.medicineId}::uuid AND "lot_id" = ${item.lotId}::uuid
        `);
        await transaction.inventoryLedger.create({ data: { type: "NHAP", locationId: item.locationId, medicineId: item.medicineId, lotId: item.lotId, qtyDelta: item.quantityBase, idempotencyKey: ledgerKey, requestHash: ledgerHash, performedBy: actorId, reason: ledgerReason } });
      }

      // Đánh dấu các lần hoàn thành vừa được hoàn kho để lần mở lại/hủy sau không hoàn trùng.
      for (const request of requests) {
        const result = request.result as unknown as RequestResultJson | null;
        if (!result || result.cancelled || result.reopened || result.reverted) continue;
        await transaction.prescriptionDispenseRequest.update({ where: { idempotencyKey: request.idempotencyKey }, data: { result: { ...(result as object), reverted: true } as unknown as Prisma.InputJsonValue } });
      }

      const now = new Date();
      const changed = mode === "CANCEL"
        ? await transaction.visit.updateMany({ where: { id: visitId, status: "CONFIRMED" }, data: { status: "CANCELLED", cancelReason: reason, cancelledAt: now, cancelledBy: actorId } })
        : await transaction.visit.updateMany({ where: { id: visitId, status: "CONFIRMED" }, data: { status: "DRAFT", reopenReason: reason, reopenedAt: now } });
      if (changed.count !== 1) throw new DispensePrescriptionDomainError("CONFLICT", "Lượt khám không còn ở trạng thái hoàn thành.");
      await transaction.prescription.update({ where: { id: prescription.id }, data: { status: mode === "CANCEL" ? "CANCELLED" : "DRAFT" } });

      const voidedCodes = await voidNationalPrescriptionCodes(transaction, prescription.id);
      if (voidedCodes.length > 0) await transaction.auditEvent.create({ data: { actorId, action: "NATIONAL_PRESCRIPTION_CODES_VOIDED", objectType: "Prescription", objectId: prescription.id, metadata: { visitId, prescriptionId: prescription.id, codes: voidedCodes, mode } } });

      const totalRestoredBase = restored.reduce((total, item) => total + item.quantityBase, 0);
      const result: CancelVisitResult = { visitId, prescriptionId: prescription.id, reason, totalRestoredBase, restored };
      const marker = mode === "CANCEL" ? { cancelled: true } : { reopened: true };
      await transaction.prescriptionDispenseRequest.create({ data: { idempotencyKey, visitId, prescriptionId: prescription.id, clinicDate: clinicToday(), result: { ...marker, ...result } as unknown as Prisma.InputJsonValue } });
      // Audit không chứa nội dung lâm sàng: chỉ số liệu và độ dài lý do (lý do đầy đủ lưu trên Visit).
      await transaction.auditEvent.create({ data: { actorId, action: mode === "CANCEL" ? "VISIT_CANCELLED" : "VISIT_REOPENED", objectType: "Visit", objectId: visitId, metadata: { visitId, prescriptionId: prescription.id, totalRestoredBase, restoredLineCount: restored.length, reasonLength: reason.length } } });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async loadCandidates(transaction: Prisma.TransactionClient, medicineIds: string[]): Promise<FefoStockCandidate[]> {
    if (medicineIds.length === 0) return [];
    const stocks = await transaction.stockByLocation.findMany({ where: { medicineId: { in: [...new Set(medicineIds)] } }, include: { location: { select: { id: true, code: true, active: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true, firstReceivedDate: true, medicine: { select: { id: true, name: true, active: true } } } } } });
    return stocks.map((stock) => ({ id: stock.id, medicineId: stock.medicineId, lotId: stock.lotId, locationId: stock.locationId, qtyOnHand: stock.qtyOnHand, lot: { id: stock.lot.id, lotNumber: stock.lot.lotNumber, expiryDate: stock.lot.expiredDate, firstReceivedDate: stock.lot.firstReceivedDate }, medicine: stock.lot.medicine, location: stock.location }));
  }
}
