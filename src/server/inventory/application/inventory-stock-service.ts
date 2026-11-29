import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { parseStockCardFilter, parseStockFilter, type StockCardFilter, type StockFilter } from "../domain/inventory-stock-command";

export type StockStatus = {
  medicineActive: boolean;
  locationActive: boolean;
};

export type ProductStockStatus = { medicineActive: boolean };

export type StockRecord = {
  scope: "location";
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: Date;
  medicine: { id: string; code: string; barcode: string | null; name: string; unitBase: MedicineBaseUnitLabel; active: boolean; imageKey: string | null };
  lot: { id: string; lotNumber: string; expiredDate: Date | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
  status: StockStatus;
};

export type ProductStockRecord = {
  scope: "product";
  id: string;
  medicineId: string;
  qtyOnHand: number;
  // Tổng tồn chỉ tính từ lô còn hợp lệ để xuất (còn hạn, vị trí active, tồn > 0) — khác
  // qtyOnHand (cộng cả lô hết hạn/inactive), dùng khi cần biết số thực sự có thể xuất.
  usableQtyOnHand: number;
  updatedAt: Date;
  medicine: { id: string; code: string; barcode: string | null; name: string; unitBase: MedicineBaseUnitLabel; active: boolean; imageKey: string | null };
  status: ProductStockStatus;
};

export type InventoryCardEntry = {
  id: string;
  type: "NHAP" | "XUAT" | "DIEU_CHINH" | "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP";
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyDelta: number;
  reason: string | null;
  isReversal: boolean;
  performedBy: string;
  performedAt: Date;
  lot: { id: string; lotNumber: string; expiredDate: Date | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
};

export type StockListItem = StockRecord | ProductStockRecord;
export type StockListResult = { items: StockListItem[]; page: number; pageSize: number; total: number; totalPages: number; view: "product" | "location" };
export type InventoryCardResult = {
  scope: "product" | "location";
  stock: StockListItem;
  items: InventoryCardEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export interface InventoryStockRepository {
  listStock(filter: StockFilter): Promise<StockListResult>;
  getStockCard(filter: StockCardFilter): Promise<InventoryCardResult>;
}

export async function listStock(input: unknown, repository: InventoryStockRepository) {
  return repository.listStock(parseStockFilter(input));
}

export async function getStockCard(input: unknown, repository: InventoryStockRepository) {
  return repository.getStockCard(parseStockCardFilter(input));
}
