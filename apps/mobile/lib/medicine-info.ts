import { mobileFetch } from "./api";
import { listMedicines } from "./medicines-api";

export type MedicineInfo = { barcode: string | null; usableQty: number };

type ProductStockResponse = { items: { medicineId: string; usableQtyOnHand?: number; qtyOnHand: number }[]; totalPages: number };

let barcodeCache: Map<string, string | null> | null = null;

async function loadBarcodes(): Promise<Map<string, string | null>> {
  if (barcodeCache) return barcodeCache;
  const map = new Map<string, string | null>();
  let page = 1; let totalPages = 1;
  do {
    const result = await listMedicines({ active: "all", page, pageSize: 100 });
    for (const medicine of result.items) map.set(medicine.id, medicine.barcode);
    totalPages = result.totalPages; page += 1;
  } while (page <= totalPages);
  barcodeCache = map;
  return map;
}

/** Mã thuốc (cache một lần) + tồn có thể xuất hiện tại của từng thuốc (luôn tải mới, vì tồn thay đổi). */
export async function loadMedicineInfo(): Promise<Map<string, MedicineInfo>> {
  const barcodes = await loadBarcodes();
  const usable = new Map<string, number>();
  let page = 1; let totalPages = 1;
  do {
    const result = await mobileFetch<ProductStockResponse>(`/api/inventory/stock?view=product&page=${page}&pageSize=100`);
    for (const item of result.items) usable.set(item.medicineId, item.usableQtyOnHand ?? item.qtyOnHand);
    totalPages = result.totalPages; page += 1;
  } while (page <= totalPages);
  const info = new Map<string, MedicineInfo>();
  for (const [id, barcode] of barcodes) info.set(id, { barcode, usableQty: usable.get(id) ?? 0 });
  return info;
}
