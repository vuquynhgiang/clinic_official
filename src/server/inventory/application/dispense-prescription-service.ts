import { clinicDateFor } from "../domain/inventory-alert-command";
import { parseDispenseVisitId, parseDispenseIdempotencyKey, parseManualAllocations, DispensePrescriptionDomainError } from "../domain/dispense-prescription-command";
import { allocateFefo, allocateManual, validatePrescriptionForFefo, type FefoPreviewPrescription, type FefoStockCandidate, type FefoPreviewResult } from "./fefo-preview-service";

export type DispenseResult = { prescriptionId: string; visitId: string; preview: FefoPreviewResult };
export type FefoAllocator = (prescription: FefoPreviewPrescription, candidates: FefoStockCandidate[]) => FefoPreviewResult;

export interface DispensePrescriptionRepository {
  dispense(visitId: string, actorId: string, idempotencyKey: string, clinicDate: string, allocate: FefoAllocator): Promise<DispenseResult>;
}

export async function dispensePrescription(visitId: unknown, actorId: string, idempotencyKey: unknown, repository: DispensePrescriptionRepository, allocationsInput?: unknown, options?: { now?: Date }): Promise<DispenseResult> {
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

  return repository.dispense(parsedVisitId, actorId, parsedIdempotencyKey, clinicDate, allocate);
}
