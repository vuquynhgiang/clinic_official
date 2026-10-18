import { mobileFetch } from "./api";

export function generateIdempotencyKey(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export type NestedMedicine = { id: string; name: string; unitBase: string };
export type NestedLot = { id: string; lotNumber: string; expiredDate: string | null };
export type NestedLocation = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };

export type DocumentKind = "COUNT" | "TRANSFER" | "DISPATCH";
export type DocumentStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
export type DispatchType = "HUY" | "TRA_NHA_CUNG_CAP";

const ROUTE_BY_KIND: Record<DocumentKind, string> = { COUNT: "count", TRANSFER: "transfers", DISPATCH: "dispatch" };
const CODE_LABEL: Record<DocumentKind, string> = { COUNT: "Kiểm kê", TRANSFER: "Chuyển kho", DISPATCH: "Xuất kho" };

export function documentKindLabel(kind: DocumentKind): string {
  return CODE_LABEL[kind];
}

export type DocumentLine = {
  id?: string;
  medicineId: string;
  lotId: string;
  locationId?: string;
  sourceLocationId?: string;
  destinationLocationId?: string;
  actualQty?: number;
  quantity?: number;
  expectedQty?: number;
  medicine?: NestedMedicine;
  lot?: NestedLot;
  location?: NestedLocation;
  sourceLocation?: NestedLocation;
  destinationLocation?: NestedLocation;
};

export type DocumentRecord = {
  id: string;
  status: DocumentStatus;
  reason: string;
  dispatchType?: DispatchType;
  supplierName?: string | null;
  lines: DocumentLine[];
} & Record<string, unknown>;

export type NormalizedDocument = {
  id: string;
  code: string;
  date: string;
  status: DocumentStatus;
  reason: string;
  dispatchType?: DispatchType;
  supplierName?: string | null;
  lines: DocumentLine[];
};

const CODE_FIELD: Record<DocumentKind, string> = { COUNT: "countCode", TRANSFER: "transferCode", DISPATCH: "dispatchCode" };
const DATE_FIELD: Record<DocumentKind, string> = { COUNT: "countDate", TRANSFER: "transferDate", DISPATCH: "dispatchDate" };

export function normalizeDocument(kind: DocumentKind, item: DocumentRecord): NormalizedDocument {
  return {
    id: item.id,
    code: String(item[CODE_FIELD[kind]] ?? ""),
    date: String(item[DATE_FIELD[kind]] ?? ""),
    status: item.status,
    reason: item.reason,
    dispatchType: item.dispatchType,
    supplierName: item.supplierName,
    lines: item.lines,
  };
}

export type DocumentListResponse = { items: DocumentRecord[]; page: number; pageSize: number; total: number; totalPages: number; nextCode: string };

export function listDocuments(kind: DocumentKind, params: { search?: string; page?: number; pageSize?: number; date?: string } = {}) {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set("search", params.search.trim());
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 20));
  if (params.date) query.set("date", params.date);
  return mobileFetch<DocumentListResponse>(`/api/inventory/${ROUTE_BY_KIND[kind]}?${query}`);
}

export function createDocument(kind: DocumentKind, input: Record<string, unknown>, idempotencyKey: string) {
  return mobileFetch<{ item: DocumentRecord }>(`/api/inventory/${ROUTE_BY_KIND[kind]}`, {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

export function updateDocument(kind: DocumentKind, id: string, input: Record<string, unknown>) {
  return mobileFetch<{ item: DocumentRecord }>(`/api/inventory/${ROUTE_BY_KIND[kind]}/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function confirmDocument(kind: DocumentKind, id: string, idempotencyKey: string) {
  // Lưu ý: khác với create/update/cancel (trả `{ item }`), action confirm trả `{ document, items, ledgerIds, replayed }`.
  return mobileFetch<{ document: DocumentRecord; replayed: boolean }>(`/api/inventory/${ROUTE_BY_KIND[kind]}/${id}/confirm`, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey }),
  });
}

export function cancelDocument(kind: DocumentKind, id: string) {
  return mobileFetch<{ item: DocumentRecord }>(`/api/inventory/${ROUTE_BY_KIND[kind]}/${id}/cancel`, { method: "POST" });
}

export type ReceiptStatus = "DRAFT" | "CONFIRMED" | "CLOSED";
export type ReceiptLineInput = { medicineId: string; lotNumber: string; expiredDate: string; quantity: number; purchasePrice: number; salePrice: number };
export type ReceiptLineRecord = ReceiptLineInput & { id: string; medicine?: NestedMedicine };
export type ReceiptRecord = {
  id: string;
  receiptCode: string;
  receiptDate: string;
  status: ReceiptStatus;
  locationId: string;
  notes: string | null;
  location?: NestedLocation;
  lines: ReceiptLineRecord[];
};
export type ReceiptListResponse = { items: ReceiptRecord[]; nextReceiptCode: string };
export type ReceiptInput = { receiptDate: string; locationId: string; notes: string | null; lines: ReceiptLineInput[] };

export function listReceipts(date?: string) {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return mobileFetch<ReceiptListResponse>(`/api/inventory/receipts${query}`);
}

export function createReceipt(input: ReceiptInput, idempotencyKey: string) {
  return mobileFetch<{ item: ReceiptRecord }>("/api/inventory/receipts", {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

export function updateReceipt(id: string, input: ReceiptInput) {
  return mobileFetch<{ item: ReceiptRecord }>(`/api/inventory/receipts/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export type CloseReceiptResult = { receiptId: string; status: ReceiptStatus; ledgerIds: string[]; replayed: boolean };

export function closeReceipt(id: string, action: "CONFIRM" | "CLOSE") {
  // Lưu ý: khác với create/update (trả `{ item }` là ReceiptRecord đầy đủ), action close trả `{ receiptId, status, ledgerIds, replayed }` — không có lines/receiptCode/...
  return mobileFetch<CloseReceiptResult>(`/api/inventory/receipts/${id}/close`, { method: "POST", body: JSON.stringify({ action }) });
}

export type ExpiryAlert = { kind: "EXPIRY"; medicineId: string; medicineName: string; severity: string; qtyOnHand: number };
export type LowStockAlert = { kind: "LOW_STOCK"; medicineId: string; medicineName: string; qtyOnHand: number; reorderThreshold: number };
export type InventoryAlertsResponse = { clinicDate: string; expiryAlerts: ExpiryAlert[]; lowStockAlerts: LowStockAlert[]; total: number };

export function getInventoryAlerts() {
  return mobileFetch<InventoryAlertsResponse>("/api/inventory/alerts");
}

export function getLocations() {
  return mobileFetch<{ items: NestedLocation[] }>("/api/inventory/locations");
}

// Vị trí kho không có API tạo tự do — chỉ có action "initialize" seed sẵn 4 vị trí cố định
// (idempotent, gọi lại nhiều lần an toàn), dùng để khởi tạo DB dev/mới trống.
export function initializeLocations() {
  return mobileFetch<{ items: NestedLocation[] }>("/api/inventory/locations", {
    method: "POST",
    body: JSON.stringify({ action: "initialize" }),
  });
}

export type StockOption = {
  id: string;
  medicineId: string;
  lotId: string;
  locationId: string;
  qtyOnHand: number;
  medicine: NestedMedicine & { barcode: string | null; active: boolean };
  lot: NestedLot;
  location: NestedLocation;
};
export type StockOptionResponse = { items: StockOption[]; page: number; total: number; totalPages: number };

export function getStockOptions(params: { search?: string; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams({ view: "location", page: String(params.page ?? 1), pageSize: String(params.pageSize ?? 100) });
  if (params.search?.trim()) query.set("search", params.search.trim());
  return mobileFetch<StockOptionResponse>(`/api/inventory/stock?${query}`);
}

/** Tải toàn bộ phiếu nhập kho (API phân trang, mặc định chỉ 10 phiếu/trang). */
export async function listAllReceipts(): Promise<ReceiptRecord[]> {
  const items: ReceiptRecord[] = [];
  let page = 1; let totalPages = 1;
  do {
    const result = await mobileFetch<ReceiptListResponse & { totalPages: number }>(`/api/inventory/receipts?page=${page}&pageSize=100`);
    items.push(...result.items);
    totalPages = result.totalPages; page += 1;
  } while (page <= totalPages);
  return items;
}
