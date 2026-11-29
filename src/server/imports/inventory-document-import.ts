import type { PrismaClient } from "@/generated/prisma/client";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { parseMedicineFilter, type MedicineRecord } from "@/server/medicine/application/medicine-service";
import { clinicToday } from "@/shared/clinic-date";
import { dateOnly, integer, looseKey, mapColumns, pickCells, text, type ColumnSpec } from "./columns";
import { ImportFileError, type ImportTable } from "./table";
import { countRows, type ImportPreview, type PreviewRow } from "./types";

/**
 * Tạo phiếu kho NHÁP từ file: mỗi file là các dòng của MỘT phiếu (nhập, kiểm kê, chuyển kho, xuất). Ở đây chỉ đọc và đối chiếu
 * dòng với danh mục (thuốc, vị trí, lô, tồn) để báo lỗi sớm; phiếu nháp được tạo qua đúng API tạo phiếu hiện có (giữ nguyên
 * mọi kiểm tra nghiệp vụ và quy tắc sổ cái), rồi người dùng mở phiếu kiểm tra và bấm Xác nhận như bình thường.
 */
export const INVENTORY_DOCUMENT_KINDS = ["receipt", "count", "transfer", "dispatch"] as const;
export type InventoryDocumentKind = (typeof INVENTORY_DOCUMENT_KINDS)[number];

type Key = "medicine" | "lot" | "expiry" | "quantity" | "purchasePrice" | "location" | "destination" | "actualQty";

const medicineColumn: ColumnSpec<Key> = { key: "medicine", header: "Thuốc", aliases: ["Tên thuốc", "Mã vạch", "Barcode", "Mã thuốc", "Tên hàng"], required: true, hint: "Mã thuốc (T00001…), barcode hoặc tên thuốc đúng như trong danh mục.", example: "Paracetamol 500mg" };
const lotColumn = (required: boolean): ColumnSpec<Key> => ({ key: "lot", header: "Số lô", aliases: ["Lô"], required, hint: required ? "Bắt buộc." : "Bỏ trống nếu thuốc chỉ có một lô còn hàng ở vị trí đó.", example: "L2401" });
const locationColumn = (header: string, required = true): ColumnSpec<Key> => ({ key: "location", header, aliases: header === "Vị trí" ? ["Mã vị trí", "Kho", "Vị trí kho"] : ["Vị trí", "Mã vị trí nguồn", "Từ vị trí"], required, hint: required ? "Mã vị trí, như trong màn Vị trí kho." : "Mã vị trí. Bỏ trống thì chia vị trí sau trên phiếu nháp.", example: "A1-01" });

export const INVENTORY_DOCUMENT_COLUMNS: Record<InventoryDocumentKind, ReadonlyArray<ColumnSpec<Key>>> = {
  receipt: [
    medicineColumn,
    { key: "lot", header: "Số lô", aliases: ["Lô"], hint: "Bỏ trống thì hệ thống tự đặt số lô theo ngày nhập.", example: "L2401" },
    { key: "expiry", header: "Hạn dùng", aliases: ["HSD", "Hạn sử dụng"], required: true, hint: "dd/mm/yyyy, không ở quá khứ.", example: "31/12/2027" },
    { key: "quantity", header: "Số lượng", aliases: ["SL"], required: true, hint: "Số nguyên dương, theo đơn vị nhỏ nhất.", example: 100 },
    { key: "purchasePrice", header: "Giá nhập", aliases: ["Giá mua", "Đơn giá"], hint: "Số nguyên (đồng). Bỏ trống = giá mua trong danh mục (chỉ khi bạn có quyền xem giá vốn).", example: 1200 },
    locationColumn("Vị trí", false),
  ],
  count: [locationColumn("Vị trí"), medicineColumn, lotColumn(false), { key: "actualQty", header: "Số lượng thực tế", aliases: ["Thực tế", "SL thực tế", "Số đếm", "Tồn thực tế"], required: true, hint: "Số đếm được, số nguyên ≥ 0.", example: 48 }],
  transfer: [
    locationColumn("Vị trí nguồn"), { key: "destination", header: "Vị trí đích", aliases: ["Đến vị trí", "Mã vị trí đích"], required: true, hint: "Mã vị trí nhận hàng, khác vị trí nguồn.", example: "B2-03" },
    medicineColumn, lotColumn(false), { key: "quantity", header: "Số lượng", aliases: ["SL"], required: true, hint: "Số nguyên dương, không vượt tồn ở vị trí nguồn.", example: 20 },
  ],
  dispatch: [locationColumn("Vị trí"), medicineColumn, lotColumn(false), { key: "quantity", header: "Số lượng", aliases: ["SL"], required: true, hint: "Số nguyên dương, không vượt tồn.", example: 5 }],
};

/** Dòng phiếu đã đối chiếu, đúng dạng mà API tạo phiếu tương ứng nhận (xem `inventory-receipt-input.ts`, `inventory-document-command.ts`). */
export type DocumentLine =
  | { medicineId: string; lotNumber?: string; expiredDate: string; quantity: number; purchasePrice: number; allocations: Array<{ locationId: string; quantity: number }> }
  | { locationId: string; medicineId: string; lotId: string; actualQty: number }
  | { sourceLocationId: string; destinationLocationId: string; medicineId: string; lotId: string; quantity: number }
  | { locationId: string; medicineId: string; lotId: string; quantity: number };

export type DocumentRowValues = { line: DocumentLine | null };

/** Bộ nhớ đệm tra cứu trong một lần xem trước (file có thể lặp lại cùng thuốc, vị trí rất nhiều lần). */
class Lookup {
  private medicines = new Map<string, MedicineRecord[]>();
  private locations = new Map<string, { id: string; active: boolean } | null>();
  private readonly repository: PrismaMedicineRepository;
  constructor(private readonly prisma: PrismaClient) { this.repository = new PrismaMedicineRepository(prisma); }

  async medicine(raw: string): Promise<{ medicine?: MedicineRecord; error?: string }> {
    let matches = this.medicines.get(raw);
    if (!matches) {
      // Ưu tiên mã thuốc nội bộ, rồi barcode đang hiệu lực, rồi tên (không phân biệt dấu, hoa thường).
      const listed = (await this.repository.list(parseMedicineFilter({ search: raw, active: "active", pageSize: 100 }))).items;
      const byCode = listed.filter((item) => item.code === raw.trim().toUpperCase());
      const byBarcode = byCode.length ? null : await this.repository.lookupBarcode(raw);
      matches = byCode.length ? byCode : byBarcode ? [byBarcode.medicine] : listed.filter((item) => looseKey(item.name) === looseKey(raw));
      this.medicines.set(raw, matches);
    }
    if (matches.length === 0) return { error: `Không tìm thấy thuốc "${raw}" (đang dùng) trong danh mục.` };
    if (matches.length > 1) return { error: `Có ${matches.length} thuốc cùng tên "${raw}"; dùng mã thuốc (T00001…) để chọn đúng thuốc.` };
    return { medicine: matches[0] };
  }

  async location(code: string): Promise<{ id?: string; error?: string }> {
    if (!this.locations.has(code)) {
      const found = await this.prisma.location.findFirst({ where: { code: { equals: code, mode: "insensitive" } }, select: { id: true, active: true } });
      this.locations.set(code, found);
    }
    const found = this.locations.get(code);
    if (!found) return { error: `Không tìm thấy vị trí "${code}".` };
    if (!found.active) return { error: `Vị trí "${code}" đã ngừng sử dụng.` };
    return { id: found.id };
  }

  /** Lô của thuốc tại vị trí: theo số lô nếu có; không có số lô thì chỉ chọn tự động khi có đúng một lô còn hàng. */
  async lot(medicineId: string, locationId: string, lotNumber: string | null): Promise<{ id?: string; onHand?: number; error?: string }> {
    const stock = await this.prisma.stockByLocation.findMany({ where: { medicineId, locationId }, select: { lotId: true, qtyOnHand: true, lot: { select: { lotNumber: true } } } });
    if (lotNumber) {
      const lot = await this.prisma.lot.findFirst({ where: { medicineId, lotNumber: { equals: lotNumber, mode: "insensitive" } }, select: { id: true } });
      if (!lot) return { error: `Thuốc này không có lô "${lotNumber}".` };
      return { id: lot.id, onHand: stock.find((item) => item.lotId === lot.id)?.qtyOnHand ?? 0 };
    }
    const withStock = stock.filter((item) => item.qtyOnHand > 0);
    if (withStock.length === 1) return { id: withStock[0].lotId, onHand: withStock[0].qtyOnHand };
    return { error: withStock.length === 0 ? "Thuốc không còn hàng ở vị trí này." : `Thuốc có ${withStock.length} lô ở vị trí này (${withStock.map((item) => item.lot.lotNumber).join(", ")}); ghi rõ số lô.` };
  }
}

/**
 * `canViewCost`: người dùng có quyền xem giá vốn. Không có thì ô Giá nhập trống là lỗi (không bao giờ lấy giá mua trong danh mục
 * để điền hộ, vì như vậy là để lộ giá vốn).
 */
export async function previewInventoryDocumentImport(prisma: PrismaClient, kind: InventoryDocumentKind, table: ImportTable, options: { canViewCost: boolean }): Promise<ImportPreview<DocumentRowValues>> {
  const columns = INVENTORY_DOCUMENT_COLUMNS[kind];
  const { mapping, missing } = mapColumns(table.headers, columns);
  if (missing.length) throw new ImportFileError(`File thiếu cột bắt buộc: ${missing.map((column) => column.header).join(", ")}.`);
  const lookup = new Lookup(prisma);
  const today = clinicToday();
  const seen = new Map<string, number>();
  const rows: PreviewRow<DocumentRowValues>[] = [];

  for (const row of table.rows) {
    const cells = pickCells(row, mapping);
    const errors: string[] = [];
    const medicineName = text(cells.medicine);
    const summary = [text(cells.location), medicineName, text(cells.lot), text(cells.quantity ?? cells.actualQty)].filter(Boolean).join(" · ");
    const fail = () => rows.push({ rowNumber: row.rowNumber, status: "error", errors, values: { line: null }, summary });

    const quantityKey = kind === "count" ? "actualQty" : "quantity";
    const quantity = integer(cells[quantityKey]);
    if (quantity === null || Number.isNaN(quantity) || quantity < (kind === "count" ? 0 : 1)) errors.push(`${kind === "count" ? "Số lượng thực tế" : "Số lượng"} phải là số nguyên ${kind === "count" ? "≥ 0" : "dương"}.`);
    const medicine = medicineName ? await lookup.medicine(medicineName) : { error: "Thiếu thuốc." };
    if (medicine.error) errors.push(medicine.error);
    const locationCode = text(cells.location);
    const location = locationCode ? await lookup.location(locationCode) : kind === "receipt" ? {} : { error: "Thiếu vị trí." };
    if (location.error) errors.push(location.error);
    if (errors.length || !medicine.medicine) { fail(); continue; }
    const qty = quantity as number;
    const medicineId = medicine.medicine.id;

    if (kind === "receipt") {
      const expiry = dateOnly(cells.expiry);
      if (expiry === null) errors.push("Thiếu hạn dùng.");
      else if (expiry === "invalid") errors.push(`Hạn dùng "${text(cells.expiry)}" không đọc được (dùng dd/mm/yyyy).`);
      else if (expiry < today) errors.push("Hạn dùng đã qua.");
      const price = integer(cells.purchasePrice);
      if (Number.isNaN(price) || (price !== null && price < 0)) errors.push("Giá nhập phải là số nguyên ≥ 0.");
      else if (price === null && !options.canViewCost) errors.push("Thiếu giá nhập.");
      const lotNumber = text(cells.lot) ?? undefined;
      const key = `${medicineId}|${lotNumber ?? ""}|${expiry}`;
      if (!errors.length && seen.has(key)) errors.push(`Trùng thuốc, số lô và hạn dùng với dòng ${seen.get(key)}.`);
      if (errors.length) { fail(); continue; }
      seen.set(key, row.rowNumber);
      rows.push({
        rowNumber: row.rowNumber, status: "ok", errors: [], summary,
        values: { line: { medicineId, ...(lotNumber ? { lotNumber } : {}), expiredDate: expiry as string, quantity: qty, purchasePrice: price ?? medicine.medicine.purchasePrice, allocations: location.id ? [{ locationId: location.id, quantity: qty }] : [] } },
      });
      continue;
    }

    const lot = await lookup.lot(medicineId, location.id as string, text(cells.lot));
    if (lot.error) { errors.push(lot.error); fail(); continue; }
    const lotId = lot.id as string;

    if (kind === "count") {
      const key = `${location.id}|${medicineId}|${lotId}`;
      if (seen.has(key)) { errors.push(`Trùng vị trí, thuốc và lô với dòng ${seen.get(key)}.`); fail(); continue; }
      seen.set(key, row.rowNumber);
      rows.push({ rowNumber: row.rowNumber, status: "ok", errors: [], summary, values: { line: { locationId: location.id as string, medicineId, lotId, actualQty: qty } } });
      continue;
    }

    if ((lot.onHand ?? 0) < qty) { errors.push(`Vượt tồn: lô này ở vị trí này chỉ còn ${lot.onHand ?? 0}.`); fail(); continue; }
    if (kind === "transfer") {
      const destinationCode = text(cells.destination);
      const destination = destinationCode ? await lookup.location(destinationCode) : { error: "Thiếu vị trí đích." };
      if (destination.error) errors.push(destination.error);
      else if (destination.id === location.id) errors.push("Vị trí nguồn và đích phải khác nhau.");
      if (errors.length) { fail(); continue; }
      rows.push({ rowNumber: row.rowNumber, status: "ok", errors: [], summary, values: { line: { sourceLocationId: location.id as string, destinationLocationId: destination.id as string, medicineId, lotId, quantity: qty } } });
      continue;
    }
    rows.push({ rowNumber: row.rowNumber, status: "ok", errors: [], summary, values: { line: { locationId: location.id as string, medicineId, lotId, quantity: qty } } });
  }
  return { kind, rows, counts: countRows(rows), ignoredColumns: table.headers.filter((header) => header && !mapping.has(header)) };
}
