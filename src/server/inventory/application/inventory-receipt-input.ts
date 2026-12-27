import { clinicTodayDate, dateOnlyToDate, isDateOnly } from "@/shared/clinic-date";

/** Một phần của dòng nhập được xếp vào một vị trí. */
export type ReceiptAllocationInput = { locationId: string; quantity: number };

export type InventoryReceiptLineInput = {
  medicineId: string;
  lotNumber: string;
  expiredDate: Date;
  quantity: number;
  purchasePrice: number;
  /** Chia dòng vào các vị trí. Nháp cho phép chưa chia đủ (tổng ≤ số lượng); xác nhận phiếu bắt buộc tổng = số lượng. */
  allocations: ReceiptAllocationInput[];
};

export type InventoryReceiptInput = {
  receiptDate: Date;
  notes: string | null;
  /** Nhà cung cấp của phiếu (một phiếu tối đa một); null = chưa chọn. */
  supplierId: string | null;
  lines: InventoryReceiptLineInput[];
};

export class InventoryReceiptInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryReceiptInputError";
  }
}

export function parseDateOnly(value: unknown): Date | null {
  return isDateOnly(value) ? dateOnlyToDate(value) : null;
}

export function defaultLotNumber(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, "0")}${String(date.getUTCMonth() + 1).padStart(2, "0")}${date.getUTCFullYear()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseInteger(value: unknown, field: string, minimum: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > 2_147_483_647) throw new InventoryReceiptInputError(`${field} phải là số nguyên từ ${minimum} và không vượt quá 2.147.483.647.`);
  return value;
}

function parseAllocations(raw: unknown, quantity: number, defaultLocationId: string): ReceiptAllocationInput[] {
  if (raw === undefined || raw === null) return defaultLocationId ? [{ locationId: defaultLocationId, quantity }] : [];
  if (!Array.isArray(raw)) throw new InventoryReceiptInputError("Phân bổ vị trí không hợp lệ.");
  const seen = new Set<string>();
  const allocations = raw.map((item) => {
    if (!isRecord(item) || typeof item.locationId !== "string" || !item.locationId.trim()) throw new InventoryReceiptInputError("Mỗi phân bổ cần chọn vị trí.");
    const locationId = item.locationId.trim();
    if (seen.has(locationId)) throw new InventoryReceiptInputError("Không chọn trùng một vị trí trong cùng một dòng.");
    seen.add(locationId);
    return { locationId, quantity: parseInteger(item.quantity, "Số lượng phân bổ", 1) };
  });
  if (allocations.reduce((sum, item) => sum + item.quantity, 0) > quantity) throw new InventoryReceiptInputError("Tổng số lượng chia vào các vị trí không được vượt số lượng của dòng.");
  return allocations;
}

export function parseInventoryReceiptInput(input: unknown): InventoryReceiptInput {
  if (!isRecord(input)) throw new InventoryReceiptInputError("Dữ liệu phiếu nhập không hợp lệ.");
  const receiptDateValue = input.receiptDate;
  const receiptDate = receiptDateValue === undefined ? clinicTodayDate() : parseDateOnly(receiptDateValue);
  // `locationId` ở đầu phiếu chỉ là tiện lợi (OCR, trợ lý AI): dòng nào không nêu phân bổ thì xếp toàn bộ vào vị trí này.
  const defaultLocationId = typeof input.locationId === "string" ? input.locationId.trim() : "";
  const rawLines = input.lines;
  if (!receiptDate || !Array.isArray(rawLines) || rawLines.length === 0) throw new InventoryReceiptInputError("Cần ngày nhập và ít nhất một detail thuốc.");

  const today = clinicTodayDate();
  const lines = rawLines.map((rawLine) => {
    if (!isRecord(rawLine)) throw new InventoryReceiptInputError("Detail thuốc không hợp lệ.");
    const medicineId = typeof rawLine.medicineId === "string" ? rawLine.medicineId.trim() : "";
    const lotNumber = typeof rawLine.lotNumber === "string" && rawLine.lotNumber.trim() ? rawLine.lotNumber.trim() : defaultLotNumber(receiptDate);
    const expiredDate = parseDateOnly(rawLine.expiredDate);
    if (!medicineId || lotNumber.length > 100 || !expiredDate) throw new InventoryReceiptInputError("Mỗi detail cần thuốc, số lô và hạn dùng hợp lệ.");
    // Lô có hạn đến hôm nay đã bị FEFO coi là hết hạn (không bán được), nên không nhận vào kho (D61).
    if (expiredDate <= today) throw new InventoryReceiptInputError("Hạn dùng phải sau hôm nay: không nhận lô đã hết hạn hoặc hết hạn hôm nay.");
    const purchasePrice = parseInteger(rawLine.purchasePrice, "Giá mua", 0);
    const quantity = parseInteger(rawLine.quantity, "Số lượng", 1);
    return { medicineId, lotNumber, expiredDate, quantity, purchasePrice, allocations: parseAllocations(rawLine.allocations, quantity, defaultLocationId) };
  });

  if (lines.some((line) => line.expiredDate < receiptDate)) throw new InventoryReceiptInputError("Hạn dùng phải từ ngày nhập kho trở đi.");
  const uniqueLineKeys = new Set<string>();
  for (const line of lines) {
    const key = `${line.medicineId}:${line.lotNumber}:${line.expiredDate.getTime()}`;
    if (uniqueLineKeys.has(key)) throw new InventoryReceiptInputError("Không được lặp cùng thuốc, số lô và hạn dùng trong một phiếu.");
    uniqueLineKeys.add(key);
  }

  const supplierId = typeof input.supplierId === "string" && input.supplierId.trim() ? input.supplierId.trim() : null;
  if (supplierId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supplierId)) throw new InventoryReceiptInputError("Nhà cung cấp không hợp lệ.");
  return { receiptDate, supplierId, notes: typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null, lines };
}
