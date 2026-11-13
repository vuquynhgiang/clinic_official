import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { parsePrescriptionLineId, parsePrescriptionLineInput, parseVisitIdForPrescription, type PrescriptionLineInput } from "../domain/prescription-command";
import { PrescriptionDomainError } from "../domain/prescription-command";

export type PrescriptionLineRecord = {
  id: string;
  prescriptionId: string;
  medicineId: string;
  quantityBase: number;
  unitBaseSnapshot: MedicineBaseUnitLabel;
  /** Đơn vị hiển thị cạnh số lượng: số lượng dòng toa đếm theo đơn vị nhỏ nhất, nên lấy đơn vị kê đơn của thuốc, chưa có thì "Cái". Không phải `unitBaseSnapshot` (Hộp/Vỉ... chỉ để tính giá). */
  quantityUnit: string;
  conversionUnitSnapshot: number;
  unitPriceSnapshot: number;
  /** Thành tiền của dòng; bằng 0 với dòng mua ngoài vì phòng khám không thu tiền dòng đó. */
  lineAmount: number;
  externalPurchase: boolean;
  doseSchedule: Array<{ slot: "morning" | "noon" | "afternoon" | "evening"; dose: number }> | null;
  mealRelation: string | null;
  asNeeded: boolean;
  dosePerTime: number | null;
  timesPerDay: number | null;
  days: number | null;
  notes: string;
  createdAt: Date;
  medicine: { id: string; name: string; active: boolean; administrationRoute?: string | null };
};

export type PrescriptionRecord = {
  id: string;
  visitId: string;
  status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED";
  totalAmount: number;
  lines: PrescriptionLineRecord[];
};

export interface PrescriptionRepository {
  findByVisitId(visitId: string): Promise<PrescriptionRecord | null>;
  createLine(visitId: string, input: PrescriptionLineInput, actorId: string): Promise<PrescriptionRecord>;
  updateLine(visitId: string, lineId: string, input: PrescriptionLineInput, actorId: string): Promise<PrescriptionRecord>;
  deleteLine(visitId: string, lineId: string, actorId: string): Promise<PrescriptionRecord>;
}

export async function getPrescription(visitId: string, repository: PrescriptionRepository) {
  const prescription = await repository.findByVisitId(parseVisitIdForPrescription(visitId));
  if (!prescription) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");
  return prescription;
}

export async function createPrescriptionLine(visitId: string, input: unknown, actorId: string, repository: PrescriptionRepository) {
  return repository.createLine(parseVisitIdForPrescription(visitId), parsePrescriptionLineInput(input), actorId);
}

export async function updatePrescriptionLine(visitId: string, lineId: string, input: unknown, actorId: string, repository: PrescriptionRepository) {
  return repository.updateLine(parseVisitIdForPrescription(visitId), parsePrescriptionLineId(lineId), parsePrescriptionLineInput(input), actorId);
}

export async function deletePrescriptionLine(visitId: string, lineId: string, actorId: string, repository: PrescriptionRepository) {
  return repository.deleteLine(parseVisitIdForPrescription(visitId), parsePrescriptionLineId(lineId), actorId);
}
