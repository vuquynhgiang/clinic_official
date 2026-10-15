import { clinicDateFor } from "../domain/inventory-alert-command";
import { parseDispenseVisitId, parseDispenseIdempotencyKey, parseManualAllocations, parseCancelReason, DispensePrescriptionDomainError } from "../domain/dispense-prescription-command";
import { allocateFefo, allocateManual, validatePrescriptionForFefo, type FefoPreviewPrescription, type FefoStockCandidate, type FefoPreviewResult } from "./fefo-preview-service";

export type DispenseResult = { prescriptionId: string; visitId: string; preview: FefoPreviewResult };
/** Một lô/vị trí đã bị trừ khi hoàn thành phiếu (nguồn: kết quả phân bổ đã lưu cùng giao dịch trừ kho). */
export type StockDeduction = { medicineId: string; medicineName: string; locationId: string; locationCode: string; lotId: string; lotNumber: string; expiryDate: string | null; quantityBase: number };
export type CancelVisitResult = { visitId: string; prescriptionId: string; reason: string; totalRestoredBase: number; restored: StockDeduction[] };
export type FefoAllocator = (prescription: FefoPreviewPrescription, candidates: FefoStockCandidate[]) => FefoPreviewResult;

export interface DispensePrescriptionRepository {
  /** Hoàn thành lượt khám: trừ kho theo toa (bỏ qua dòng mua ngoài) và chốt phiếu trong cùng một giao dịch. */
  completeVisit(visitId: string, actorId: string, idempotencyKey: string, clinicDate: string, allocate: FefoAllocator): Promise<DispenseResult>;
}

export interface VisitStockRepository {
  /** Các lô/vị trí đã bị trừ cho lượt khám (rỗng nếu chưa trừ, hoặc đã hoàn kho). null nếu không có lượt khám. */
  listStockDeductions(visitId: string): Promise<{ items: StockDeduction[]; restored: boolean } | null>;
  /** Hủy phiếu đã hoàn thành: hoàn kho bằng bút toán nhập mới và chuyển Visit/toa sang CANCELLED trong một giao dịch. */
  cancelVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult>;
  /** Mở lại phiếu đã hoàn thành để chỉnh sửa: hoàn kho như hủy nhưng Visit/toa quay về DRAFT để sửa và hoàn thành lại. */
  reopenVisit(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<CancelVisitResult>;
}

/**
 * Hoàn thành phiếu khám: duy nhất một đường trừ tồn kho theo toa. Phiếu chuyển sang CONFIRMED và kho chỉ bị trừ khi
 * mọi dòng cần trừ đều đủ tồn; thiếu tồn ở bất kỳ dòng nào thì không trừ gì và không chốt phiếu.
 */
export async function completeVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, repository: DispensePrescriptionRepository, allocationsInput?: unknown, options?: { now?: Date }): Promise<DispenseResult> {
  const parsedVisitId = parseDispenseVisitId(visitId);
  const parsedIdempotencyKey = parseDispenseIdempotencyKey(idempotencyKey);
  const manualAllocations = parseManualAllocations(allocationsInput);
  const clinicDate = clinicDateFor(options?.now ?? new Date());

  const allocate: FefoAllocator = (prescription, candidates) => {
    validatePrescriptionForFefo(prescription);
    const lines = manualAllocations
      ? allocateManual(prescription.lines, candidates, manualAllocations, clinicDate)
      : allocateFefo(prescription.lines, candidates, clinicDate);
    const totalRequestedBase = lines.reduce((total, line) => total + line.quantityRequestedBase, 0);
    const totalAllocatedBase = lines.reduce((total, line) => total + line.quantityAllocatedBase, 0);
    const fullyAvailable = lines.every((line) => line.fullyAvailable);
    if (!fullyAvailable) throw new DispensePrescriptionDomainError("INSUFFICIENT_STOCK", "Không đủ tồn kho để trừ tồn cho toa thuốc này.");
    return { prescriptionId: prescription.id, visitId: prescription.visitId, clinicDate, totalRequestedBase, totalAllocatedBase, shortageBase: 0, fullyAvailable, lines };
  };

  return repository.completeVisit(parsedVisitId, actorId, parsedIdempotencyKey, clinicDate, allocate);
}

/**
 * Hủy phiếu khám đã hoàn thành. Sổ kho append-only nên không sửa/xóa dòng xuất cũ: kho được hoàn lại bằng các bút toán
 * NHAP mới đúng lô và vị trí đã xuất. Bắt buộc có lý do. Lượt khám chỉ hủy được một lần.
 */
export async function cancelCompletedVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, reason: unknown, repository: VisitStockRepository): Promise<CancelVisitResult> {
  return repository.cancelVisit(parseDispenseVisitId(visitId), actorId, parseDispenseIdempotencyKey(idempotencyKey), parseCancelReason(reason));
}

/**
 * Mở lại phiếu khám đã hoàn thành để chỉnh sửa. Kho được hoàn lại đúng lô/vị trí đã xuất bằng bút toán NHAP mới
 * (sổ kho append-only); phiếu và toa trở về DRAFT. Khi hoàn thành lại, kho được trừ theo nội dung mới (FEFO lại).
 */
export async function reopenCompletedVisit(visitId: unknown, actorId: string, idempotencyKey: unknown, reason: unknown, repository: VisitStockRepository): Promise<CancelVisitResult> {
  return repository.reopenVisit(parseDispenseVisitId(visitId), actorId, parseDispenseIdempotencyKey(idempotencyKey), parseCancelReason(reason));
}

export async function getVisitStockDeductions(visitId: unknown, repository: VisitStockRepository) {
  const result = await repository.listStockDeductions(parseDispenseVisitId(visitId));
  if (!result) throw new DispensePrescriptionDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  return result;
}
