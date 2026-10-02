import { clinicDateFor, dateOnlyFromDate } from "../domain/inventory-alert-command";
import { parseFefoPreviewVisitId, FefoPreviewDomainError } from "../domain/fefo-preview-command";

export type FefoPrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; medicine: { id: string; name: string; active: boolean } };
export type FefoPreviewPrescription = { id: string; visitId: string; visitStatus: "DRAFT" | "CONFIRMED" | "CANCELLED"; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; lines: FefoPrescriptionLine[] };
export type FefoStockCandidate = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  lot: { id: string; lotNumber: string; expiryDate: Date | null; firstReceivedDate: Date | null };
  medicine: { id: string; name: string; active: boolean };
  location: { id: string; code: string; active: boolean };
};

export type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
export type FefoExcludedCandidate = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: "INACTIVE_MEDICINE" | "INACTIVE_LOCATION" | "ZERO_STOCK" | "MISSING_EXPIRY" | "EXPIRED" };
export type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcludedCandidate[] };
export type FefoPreviewResult = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };

export interface FefoPreviewRepository {
  findPrescriptionForPreview(visitId: string): Promise<FefoPreviewPrescription | null>;
  listStockCandidates(medicineIds: string[]): Promise<FefoStockCandidate[]>;
}

function compareText(left: string, right: string) { return left < right ? -1 : left > right ? 1 : 0; }

function compareCandidates(left: FefoStockCandidate, right: FefoStockCandidate) {
  const leftExpiry = left.lot.expiryDate ? dateOnlyFromDate(left.lot.expiryDate) : "9999-12-31";
  const rightExpiry = right.lot.expiryDate ? dateOnlyFromDate(right.lot.expiryDate) : "9999-12-31";
  return compareText(leftExpiry, rightExpiry)
    || compareText(left.lot.firstReceivedDate ? dateOnlyFromDate(left.lot.firstReceivedDate) : "9999-12-31", right.lot.firstReceivedDate ? dateOnlyFromDate(right.lot.firstReceivedDate) : "9999-12-31")
    || compareText(left.lot.lotNumber, right.lot.lotNumber)
    || compareText(left.location.code, right.location.code)
    || compareText(left.id, right.id);
}

function excludedReason(candidate: FefoStockCandidate, clinicDate: string): FefoExcludedCandidate["reasonCode"] | null {
  if (!candidate.medicine.active) return "INACTIVE_MEDICINE";
  if (!candidate.location.active) return "INACTIVE_LOCATION";
  if (candidate.qtyOnHand <= 0) return "ZERO_STOCK";
  if (!candidate.lot.expiryDate) return "MISSING_EXPIRY";
  if (dateOnlyFromDate(candidate.lot.expiryDate) <= clinicDate) return "EXPIRED";
  return null;
}

export function validatePrescriptionForFefo(prescription: FefoPreviewPrescription): void {
  if (prescription.visitStatus !== "DRAFT" || prescription.status !== "DRAFT") throw new FefoPreviewDomainError("CONFLICT", "Chỉ toa thuốc nháp của lượt khám nháp mới được kiểm tra tồn.");
  if (prescription.lines.length === 0) throw new FefoPreviewDomainError("CONFLICT", "Toa thuốc chưa có dòng thuốc để kiểm tra tồn.");
  if (prescription.lines.some((line) => !line.medicine.active)) throw new FefoPreviewDomainError("CONFLICT", "Toa thuốc có thuốc đã ngừng sử dụng.");
  if (prescription.lines.some((line) => !Number.isInteger(line.quantityBase) || line.quantityBase <= 0)) throw new FefoPreviewDomainError("CONFLICT", "Toa thuốc có số lượng không hợp lệ.");
}

export function allocateFefo(lines: FefoPrescriptionLine[], candidatesInput: FefoStockCandidate[], clinicDate: string): FefoPreviewLine[] {
  const candidates = [...candidatesInput].sort(compareCandidates);
  const remaining = new Map(candidates.map((candidate) => [candidate.id, candidate.qtyOnHand]));
  const allocatedStockIds = new Set<string>();
  return lines.map((line) => {
    const allocations: FefoAllocation[] = [];
    const excluded: FefoExcludedCandidate[] = [];
    let required = line.quantityBase;
    for (const candidate of candidates) {
      if (candidate.medicineId !== line.medicineId) continue;
      const reason = excludedReason(candidate, clinicDate);
      if (reason) {
        excluded.push({ stockId: candidate.id, medicineId: candidate.medicineId, lotId: candidate.lot.id, lotNumber: candidate.lot.lotNumber, expiryDate: candidate.lot.expiryDate ? dateOnlyFromDate(candidate.lot.expiryDate) : null, locationId: candidate.location.id, locationCode: candidate.location.code, qtyOnHand: candidate.qtyOnHand, reasonCode: reason });
        continue;
      }
      if (allocatedStockIds.has(candidate.id)) continue;
      const available = remaining.get(candidate.id) ?? 0;
      if (available <= 0 || required <= 0) continue;
      const quantityBase = Math.min(required, available);
      allocations.push({ stockId: candidate.id, medicineId: candidate.medicineId, lotId: candidate.lot.id, lotNumber: candidate.lot.lotNumber, expiryDate: dateOnlyFromDate(candidate.lot.expiryDate!), locationId: candidate.location.id, locationCode: candidate.location.code, quantityBase });
      allocatedStockIds.add(candidate.id);
      remaining.set(candidate.id, available - quantityBase);
      required -= quantityBase;
    }
    const quantityAllocatedBase = line.quantityBase - required;
    return { lineId: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, quantityRequestedBase: line.quantityBase, quantityAllocatedBase, shortageBase: required, fullyAvailable: required === 0, allocations, excluded };
  });
}

export async function previewPrescription(visitId: string, repository: FefoPreviewRepository, options?: { now?: Date; clinicDate?: string }): Promise<FefoPreviewResult> {
  const parsedVisitId = parseFefoPreviewVisitId(visitId);
  const prescription = await repository.findPrescriptionForPreview(parsedVisitId);
  if (!prescription) throw new FefoPreviewDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");
  validatePrescriptionForFefo(prescription);

  const clinicDate = options?.clinicDate ?? clinicDateFor(options?.now ?? new Date());
  const candidates = await repository.listStockCandidates([...new Set(prescription.lines.map((line) => line.medicineId))]);
  const lines = allocateFefo(prescription.lines, candidates, clinicDate);
  const totalRequestedBase = lines.reduce((total, line) => total + line.quantityRequestedBase, 0);
  const totalAllocatedBase = lines.reduce((total, line) => total + line.quantityAllocatedBase, 0);
  return { prescriptionId: prescription.id, visitId: prescription.visitId, clinicDate, totalRequestedBase, totalAllocatedBase, shortageBase: totalRequestedBase - totalAllocatedBase, fullyAvailable: lines.every((line) => line.fullyAvailable), lines };
}
