import { ApiRequestError, mobileFetch, mobileUploadFile } from "./api";

export type MedicineType = "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế";
// Danh sách đơn vị cơ sở khớp `src/shared/medicine-units.ts` của web (mobile là package riêng nên chép lại).
export const MEDICINE_UNIT_BASES = ["Hộp", "Cái", "Viên", "Gói", "Chai", "Lọ", "Ống", "Tuýp", "Vỉ", "Ống tiêm", "Túi", "Miếng", "Thang"] as const;
export type MedicineUnitBase = (typeof MEDICINE_UNIT_BASES)[number];

export type MedicineRecord = {
  id: string;
  barcode: string | null;
  name: string;
  medicineType: MedicineType;
  unitBase: MedicineUnitBase;
  description: string | null;
  price: number;
  purchasePrice: number;
  conversionUnit: number;
  reorderThreshold: number;
  active: boolean;
  imageKey: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MedicineListResponse = { items: MedicineRecord[]; page: number; pageSize: number; total: number; totalPages: number };

export type MedicineInput = {
  barcode: string | null;
  name: string;
  medicineType: MedicineType;
  unitBase: MedicineUnitBase;
  description: string | null;
  price: number;
  purchasePrice: number;
  conversionUnit: number;
  reorderThreshold: number;
};

export type MedicineSpecificationRecord = { barcode: string | null; unitBase: MedicineUnitBase; conversionUnit: number };

export function listMedicines(params: { search?: string; active?: "active" | "inactive" | "all"; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set("search", params.search.trim());
  query.set("active", params.active ?? "active");
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 20));
  return mobileFetch<MedicineListResponse>(`/api/medicines?${query}`);
}

export function createMedicine(input: MedicineInput) {
  return mobileFetch<{ item: MedicineRecord }>("/api/medicines", { method: "POST", body: JSON.stringify(input) });
}

export function updateMedicine(id: string, input: MedicineInput) {
  return mobileFetch<{ item: MedicineRecord }>("/api/medicines", { method: "PATCH", body: JSON.stringify({ id, ...input }) });
}

export function deactivateMedicine(id: string) {
  return mobileFetch<{ item: MedicineRecord }>("/api/medicines", { method: "PATCH", body: JSON.stringify({ id, active: false }) });
}

export function activateMedicine(id: string) {
  return mobileFetch<{ item: MedicineRecord }>("/api/medicines", { method: "PATCH", body: JSON.stringify({ id, active: true }) });
}

export async function lookupMedicineByBarcode(barcode: string): Promise<{ medicine: MedicineRecord; specification: MedicineSpecificationRecord } | null> {
  try {
    return await mobileFetch<{ medicine: MedicineRecord; specification: MedicineSpecificationRecord }>(`/api/medicines/lookup?barcode=${encodeURIComponent(barcode)}`);
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 404) return null;
    throw cause;
  }
}

export function getMedicineImagePath(id: string): string {
  return `/api/medicines/${id}/image`;
}

export function uploadMedicineImage(id: string, photo: { uri: string; name: string; type: string }) {
  return mobileUploadFile<{ item: { id: string; isDefault: boolean } }>(`/api/medicines/${id}/images`, "image", photo);
}
