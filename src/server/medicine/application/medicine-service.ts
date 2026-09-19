import { MedicineFilterSchema, MedicineInputSchema, type MedicineFilter, type MedicineInput, MedicineDomainError } from "../domain/medicine-command";

export type MedicineRecord = {
  id: string;
  barcode: string | null;
  name: string;
  unitBase: "Hộp" | "Cái" | "Vỉ";
  description: string | null;
  priceVnd: number;
  purchasePriceVnd: number;
  conversionUnit: number;
  reorderThreshold: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type MedicineListResult = { items: MedicineRecord[]; page: number; pageSize: number; total: number; totalPages: number };

export interface MedicineRepository {
  list(filter: MedicineFilter): Promise<MedicineListResult>;
  create(input: MedicineInput, actorId: string): Promise<MedicineRecord>;
  update(id: string, input: MedicineInput, actorId: string): Promise<MedicineRecord>;
  deactivate(id: string, actorId: string): Promise<MedicineRecord>;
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
