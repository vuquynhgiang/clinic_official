import { clinicTodayDate, dateOnlyToDate, isDateOnly } from "@/shared/clinic-date";

export type InventoryReceiptLineInput = {
  medicineId: string;
  lotNumber: string;
  expiredDate: Date;
  quantity: number;
  purchasePrice: number;
  salePrice: number;
};

export type InventoryReceiptInput = {
  receiptDate: Date;
  locationId: string;
  notes: string | null;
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

export function parseInventoryReceiptInput(input: unknown): InventoryReceiptInput {
  if (!isRecord(input)) throw new InventoryReceiptInputError("Dữ liệu phiếu nhập không hợp lệ.");
  const receiptDateValue = input.receiptDate;
  const receiptDate = receiptDateValue === undefined ? clinicTodayDate() : parseDateOnly(receiptDateValue);
  const locationId = typeof input.locationId === "string" ? input.locationId.trim() : "";
  const rawLines = input.lines;
  if (!receiptDate || !locationId || !Array.isArray(rawLines) || rawLines.length === 0) throw new InventoryReceiptInputError("Cần ngày nhập, vị trí và ít nhất một detail thuốc.");

  const today = clinicTodayDate();
  const lines = rawLines.map((rawLine) => {
    if (!isRecord(rawLine)) throw new InventoryReceiptInputError("Detail thuốc không hợp lệ.");
    const medicineId = typeof rawLine.medicineId === "string" ? rawLine.medicineId.trim() : "";
    const lotNumber = typeof rawLine.lotNumber === "string" && rawLine.lotNumber.trim() ? rawLine.lotNumber.trim() : defaultLotNumber(receiptDate);
    const expiredDate = parseDateOnly(rawLine.expiredDate);
    if (!medicineId || lotNumber.length > 100 || !expiredDate) throw new InventoryReceiptInputError("Mỗi detail cần thuốc, số lô và hạn dùng hợp lệ.");
    if (expiredDate < today) throw new InventoryReceiptInputError("Hạn dùng phải là ngày hợp lệ và không được ở quá khứ.");
    const purchasePrice = parseInteger(rawLine.purchasePrice, "Giá mua", 0);
    const salePrice = parseInteger(rawLine.salePrice, "Giá bán", 0);
    if (salePrice < purchasePrice) throw new InventoryReceiptInputError("Giá bán không được thấp hơn giá mua.");
    return {
      medicineId,
      lotNumber,
      expiredDate,
      quantity: parseInteger(rawLine.quantity, "Số lượng", 1),
      purchasePrice,
      salePrice,
    };
  });

  if (lines.some((line) => line.expiredDate < receiptDate)) throw new InventoryReceiptInputError("Hạn dùng phải từ ngày nhập kho trở đi.");
  const uniqueLineKeys = new Set<string>();
  for (const line of lines) {
    const key = `${line.medicineId}:${line.lotNumber}:${line.expiredDate.getTime()}`;
    if (uniqueLineKeys.has(key)) throw new InventoryReceiptInputError("Không được lặp cùng thuốc, số lô và hạn dùng trong một phiếu.");
    uniqueLineKeys.add(key);
  }

  return { receiptDate, locationId, notes: typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null, lines };
}
