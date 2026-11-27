import { normalizeHeader, type CellValue, type ImportRow } from "./table";

/**
 * Mô tả cột của một loại file nhập và cách đọc giá trị ô. Mỗi cột có một tiêu đề chuẩn (dùng trong file mẫu) và các tên
 * khác người dùng hay đặt; khớp sau khi chuẩn hóa (không dấu, hoa thường). Giá trị đọc ra là giá trị "thô" đã làm sạch;
 * kiểm tra nghiệp vụ vẫn do schema của từng nghiệp vụ đảm nhận.
 */
export type ColumnSpec<K extends string = string> = {
  key: K;
  header: string;
  aliases?: string[];
  required?: boolean;
  /** Ghi chú cách điền, hiện trong sheet "Hướng dẫn" của file mẫu. */
  hint: string;
  example: string | number;
};

export type ParsedCells<K extends string> = Partial<Record<K, CellValue>>;

/** Gắn mỗi tiêu đề trong file vào khóa cột; tiêu đề không khớp thì bỏ qua (cột riêng của người dùng). */
export function mapColumns<K extends string>(headers: string[], columns: ReadonlyArray<ColumnSpec<K>>): { mapping: Map<string, K>; missing: ColumnSpec<K>[] } {
  const byName = new Map<string, K>();
  for (const column of columns) for (const name of [column.header, ...(column.aliases ?? [])]) byName.set(normalizeHeader(name), column.key);
  const mapping = new Map<string, K>();
  for (const header of headers) {
    const key = byName.get(normalizeHeader(header));
    if (key && ![...mapping.values()].includes(key)) mapping.set(header, key);
  }
  const found = new Set(mapping.values());
  return { mapping, missing: columns.filter((column) => column.required && !found.has(column.key)) };
}

export function pickCells<K extends string>(row: ImportRow, mapping: Map<string, K>): ParsedCells<K> {
  const cells: ParsedCells<K> = {};
  for (const [header, key] of mapping) cells[key] = row.cells[header] ?? null;
  return cells;
}

// ---------- đọc giá trị ô ----------

export const text = (value: CellValue | undefined): string | null => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const result = String(value).trim();
  return result === "" ? null : result;
};

/** Số nguyên: nhận 1200000, "1.200.000", "1,200,000", "1 200 000". `null` khi ô trống; `NaN` khi không đọc được. */
export function integer(value: CellValue | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : Number.NaN;
  const raw = String(value).trim().replace(/\s/g, "").replace(/đ|vnd|₫/gi, "");
  if (raw === "") return null;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(raw)) return Number(raw.replace(/[.,]/g, ""));
  return /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
}

/**
 * Ngày lịch `YYYY-MM-DD`. Ô ngày của Excel (đối tượng Date ở 00:00 UTC), số sê-ri Excel, `dd/MM/yyyy`, `d-M-yyyy` hoặc
 * `yyyy-MM-dd`. `null` khi trống; chuỗi `"invalid"` khi không đọc được (để báo lỗi đúng ô).
 */
export function dateOnly(value: CellValue | undefined): string | null | "invalid" {
  if (value === null || value === undefined || value === "") return null;
  const fromParts = (year: number, month: number, day: number) => {
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : "invalid";
  };
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "invalid" : fromParts(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 1 || value > 2_958_465) return "invalid";
    return new Date(Date.UTC(1899, 11, 30) + value * 86_400_000).toISOString().slice(0, 10);
  }
  const raw = String(value).trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (match) return fromParts(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (match) return fromParts(Number(match[3]), Number(match[2]), Number(match[1]));
  return "invalid";
}

/** Chọn trong danh sách giá trị hợp lệ, không phân biệt dấu/hoa thường; có thêm các tên gọi khác. */
export function choice<T extends string>(value: CellValue | undefined, options: readonly T[], aliases: Record<string, T> = {}): T | null | "invalid" {
  const raw = text(value);
  if (raw === null) return null;
  const key = normalizeHeader(raw);
  for (const option of options) if (normalizeHeader(option) === key) return option;
  for (const [alias, option] of Object.entries(aliases)) if (normalizeHeader(alias) === key) return option;
  return "invalid";
}

/** Khóa so trùng cho chữ: không dấu, hoa thường, gộp khoảng trắng. */
export const looseKey = (value: string) => normalizeHeader(value);
