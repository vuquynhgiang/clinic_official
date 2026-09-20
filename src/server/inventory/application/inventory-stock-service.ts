import { parseStockCardFilter, parseStockFilter, type StockCardFilter, type StockFilter } from "../domain/inventory-stock-command";

export type StockStatus = {
  medicineActive: boolean;
  locationActive: boolean;
};

export type StockRecord = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  updatedAt: Date;
  medicine: { id: string; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; active: boolean };
  lot: { id: string; lotNumber: string; expiredDate: Date | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
  status: StockStatus;
};

export type InventoryCardEntry = {
  id: string;
  type: "NHAP" | "XUAT";
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyDelta: number;
  performedBy: string;
  performedAt: Date;
};

export type StockListResult = { items: StockRecord[]; page: number; pageSize: number; total: number; totalPages: number };
export type InventoryCardResult = {
  stock: StockRecord;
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
