import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { MedicineFilterSchema, MedicineInputSchema, MedicineSpecificationInputSchema, type MedicineFilter, type MedicineInput, type MedicineSpecificationInput, MedicineDomainError } from "../domain/medicine-command";

export type MedicineRecord = {
  id: string;
  barcode: string | null;
  name: string;
  medicineType: "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế";
  unitBase: MedicineBaseUnitLabel;
  description: string | null;
  price: number;
  purchasePrice: number;
  conversionUnit: number;
  reorderThreshold: number;
  /** Mã nội bộ T00001... (database cấp khi tạo, không đổi). */
  code: string;
  registrationNumber: string | null;
  /** Liên kết tới danh mục thuốc dùng chung (bản sao national_drugs). */
  nationalDrugId: string | null;
  activeIngredient: string | null;
  strength: string | null;
  dosageForm: string | null;
  prescriptionGroup: string;
  prescribingUnit: string | null;
  administrationRoute: string | null;
  storageCondition: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};
export type MedicineSpecificationRecord = { id: string; medicineId: string; barcode: string | null; unitBase: MedicineRecord["unitBase"]; conversionUnit: number; effectiveFrom: Date; effectiveTo: Date | null };

/** `nationalGapCount`: số thuốc đang dùng còn thiếu dữ liệu đơn thuốc quốc gia (không tính dụng cụ y tế). */
export type MedicineListResult = { items: MedicineRecord[]; page: number; pageSize: number; total: number; totalPages: number; nationalGapCount: number };

export interface MedicineRepository {
  list(filter: MedicineFilter): Promise<MedicineListResult>;
  create(input: MedicineInput, actorId: string): Promise<MedicineRecord>;
  update(id: string, input: MedicineInput, actorId: string): Promise<MedicineRecord>;
  deactivate(id: string, actorId: string): Promise<MedicineRecord>;
  activate(id: string, actorId: string): Promise<MedicineRecord>;
  lookupBarcode(barcode: string, at?: Date): Promise<{ medicine: MedicineRecord; specification: MedicineSpecificationRecord } | null>;
  listSpecifications(medicineId: string): Promise<MedicineSpecificationRecord[]>;
  createSpecification(medicineId: string, input: MedicineSpecificationInput, actorId: string): Promise<MedicineSpecificationRecord>;
}

export function parseMedicineInput(input: unknown): MedicineInput {
  const result = MedicineInputSchema.safeParse(input);
  if (!result.success) throw new MedicineDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Dữ liệu thuốc không hợp lệ.");
  return result.data;
}

export function parseMedicineFilter(input: unknown): MedicineFilter {
  const result = MedicineFilterSchema.safeParse(input);
  if (!result.success) throw new MedicineDomainError("VALIDATION_ERROR", "Bộ lọc thuốc không hợp lệ.");
  return result.data;
}

export async function listMedicines(input: unknown, repository: MedicineRepository) {
  return repository.list(parseMedicineFilter(input));
}

export async function createMedicine(input: unknown, actorId: string, repository: MedicineRepository) {
  return repository.create(parseMedicineInput(input), actorId);
}

export async function updateMedicine(id: string, input: unknown, actorId: string, repository: MedicineRepository) {
  if (!id) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu mã thuốc.");
  return repository.update(id, parseMedicineInput(input), actorId);
}

export async function deactivateMedicine(id: string, actorId: string, repository: MedicineRepository) {
  if (!id) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu mã thuốc.");
  return repository.deactivate(id, actorId);
}

export async function activateMedicine(id: string, actorId: string, repository: MedicineRepository) {
  if (!id) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu mã thuốc.");
  return repository.activate(id, actorId);
}

export async function lookupMedicineBarcode(input: unknown, repository: MedicineRepository) {
  const barcode = typeof input === "string" ? input.trim() : "";
  if (!barcode) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu barcode.");
  return repository.lookupBarcode(barcode);
}

export async function listMedicineSpecifications(medicineId: string, repository: MedicineRepository) {
  if (!medicineId) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu mã thuốc.");
  return repository.listSpecifications(medicineId);
}

export async function createMedicineSpecification(medicineId: string, input: unknown, actorId: string, repository: MedicineRepository) {
  if (!medicineId) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu mã thuốc.");
  const result = MedicineSpecificationInputSchema.safeParse(input);
  if (!result.success) throw new MedicineDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Quy cách không hợp lệ.");
  return repository.createSpecification(medicineId, result.data, actorId);
}
