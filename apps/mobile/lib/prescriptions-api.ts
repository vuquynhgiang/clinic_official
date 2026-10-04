import { mobileFetch } from "./api";

export type PrescriptionLineRecord = {
  id: string;
  medicineId: string;
  quantityBase: number;
  unitBaseSnapshot: string;
  conversionUnitSnapshot: number;
  unitPriceSnapshot: number;
  medicine: { id: string; name: string; active: boolean };
  lineAmount: number;
};

export type PrescriptionRecord = { id: string; visitId: string; status: string; totalAmount: number; lines: PrescriptionLineRecord[] };

export function getPrescriptionForVisit(visitId: string) {
  return mobileFetch<{ item: PrescriptionRecord }>(`/api/clinical/visits/${visitId}/prescription`);
}
