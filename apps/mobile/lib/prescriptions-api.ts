import { mobileFetch } from "./api";

export type PrescriptionLineRecord = {
  id: string;
  medicineId: string;
  quantityBase: number;
  unitBaseSnapshot: string;
  conversionUnitSnapshot: number;
  unitPriceSnapshot: number;
  notes: string;
  medicine: { id: string; name: string; active: boolean };
  /** Bằng 0 với dòng mua ngoài (không thu tiền). */
  lineAmount: number;
  /** Mua ngoài: giữ trong toa nhưng không trừ kho. Thiết lập trên web; app chỉ hiển thị. */
  externalPurchase?: boolean;
};

export type PrescriptionStatus = "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED";

export type PrescriptionRecord = { id: string; visitId: string; status: PrescriptionStatus; totalAmount: number; lines: PrescriptionLineRecord[] };

export function getPrescriptionForVisit(visitId: string) {
  return mobileFetch<{ item: PrescriptionRecord }>(`/api/clinical/visits/${visitId}/prescription`);
}

export type PrescriptionLineInput = { medicineId: string; quantityBase: number; notes?: string; unitPrice?: number; externalPurchase?: boolean };

export function addPrescriptionLine(visitId: string, input: PrescriptionLineInput) {
  return mobileFetch<{ item: PrescriptionRecord }>(`/api/clinical/visits/${visitId}/prescription`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updatePrescriptionLine(visitId: string, lineId: string, input: PrescriptionLineInput) {
  return mobileFetch<{ item: PrescriptionRecord }>(`/api/clinical/visits/${visitId}/prescription/lines/${lineId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function deletePrescriptionLine(visitId: string, lineId: string) {
  return mobileFetch<{ item: PrescriptionRecord }>(`/api/clinical/visits/${visitId}/prescription/lines/${lineId}`, { method: "DELETE" });
}

export type PreviewAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
export type PreviewExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
export type PreviewCandidate = { stockId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; qtyOnHand: number };

export type FefoPreviewLine = PreviewLineResult;

export type PreviewLineResult = {
  lineId: string;
  medicineId: string;
  medicineName: string;
  quantityRequestedBase: number;
  quantityAllocatedBase: number;
  shortageBase: number;
  fullyAvailable: boolean;
  allocations: PreviewAllocation[];
  excluded: PreviewExcluded[];
  availableCandidates: PreviewCandidate[];
};

export type FefoPreviewResult = {
  prescriptionId: string;
  visitId: string;
  clinicDate: string;
  totalRequestedBase: number;
  totalAllocatedBase: number;
  shortageBase: number;
  fullyAvailable: boolean;
  lines: PreviewLineResult[];
};

export function previewPrescription(visitId: string) {
  return mobileFetch<{ preview: FefoPreviewResult }>(`/api/clinical/visits/${visitId}/prescription/preview`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export type CompleteAllocation = { lineId: string; stockId: string; quantityBase: number };

/**
 * Hoàn thành phiếu khám: chốt phiếu và trừ tồn kho theo toa trong cùng một giao dịch. `allocations` là phân bổ
 * lô người dùng đã xác nhận (mặc định lấy từ đề xuất FEFO); bỏ trống thì server tự phân bổ FEFO.
 */
export function completeVisit(visitId: string, idempotencyKey: string, allocations?: CompleteAllocation[]) {
  return mobileFetch<{ item: { prescriptionId: string; visitId: string; preview: FefoPreviewResult } }>(`/api/clinical/visits/${visitId}/complete`, {
    method: "POST",
    body: JSON.stringify(allocations ? { allocations } : {}),
    headers: { "Idempotency-Key": idempotencyKey },
  });
}
