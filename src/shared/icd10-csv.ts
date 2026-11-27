import { parseCsv } from "./csv.ts";

/**
 * Đọc file CSV danh mục mã bệnh ICD-10 (thuần, không truy cập CSDL). Dùng chung cho màn nhập file của phòng khám (database
 * riêng) và lệnh nạp của quản trị nền tảng (`scripts/tenancy/icd10-import.mjs`, database dùng chung). Chỉ dùng import tương đối
 * để lệnh .mjs chạy thẳng được file này bằng Node.
 */

/** Mã ICD-10 dạng chữ + 2 số, có thể kèm phần mở rộng sau dấu chấm (A00, J00, M25.5, S72.00). */
export const ICD_CODE_PATTERN = /^[A-Z]\d{2}(\.\d{1,2})?$/;
export const normalizeIcdCode = (value: string): string => value.replace(/\s+/g, "").toUpperCase();

export function chapterOf(code: string, chapters: Array<{ chapter: string; rangeCode: string }>): string | null {
  const head = code.slice(0, 3);
  for (const item of chapters) {
    const [from, to] = item.rangeCode.split(/[–-]/).map((part) => part.trim());
    if (from && to && head >= from && head <= to) return item.chapter;
  }
  return null;
}

export const MAX_ICD_IMPORT_ROWS = 50_000;
const MAX_ERRORS_SHOWN = 15;

export class IcdCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IcdCsvError";
  }
}

export type ParsedIcdCsv = { rows: number; entries: Array<[string, { name: string; chapter: string | null }]>; skipped: number; errors: string[] };

/**
 * CSV UTF-8 có cột mã bệnh và tên bệnh, có hoặc không có dòng tiêu đề (dòng đầu là tiêu đề nếu ô mã không giống mã ICD).
 * Dòng sai bị bỏ qua và báo lý do; mã lặp lại thì dòng sau thắng.
 */
export function parseIcd10Csv(text: string, chapters: Array<{ chapter: string; rangeCode: string }>): ParsedIcdCsv {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new IcdCsvError("File trống.");
  const first = rows[0];
  const hasHeader = !ICD_CODE_PATTERN.test(normalizeIcdCode(first[0] ?? ""));
  let codeColumn = 0;
  let nameColumn = 1;
  if (hasHeader) {
    const find = (pattern: RegExp) => first.findIndex((value) => pattern.test(value.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase()));
    codeColumn = find(/^(ma|code|icd|ma benh|ma icd)/);
    nameColumn = find(/^(ten|name|ten benh|mo ta)/);
    if (codeColumn < 0 || nameColumn < 0) throw new IcdCsvError("Không nhận ra cột mã bệnh và tên bệnh ở dòng tiêu đề (cần cột bắt đầu bằng “Mã” và “Tên”).");
  }
  const data = hasHeader ? rows.slice(1) : rows;
  if (data.length > MAX_ICD_IMPORT_ROWS) throw new IcdCsvError(`File quá lớn (tối đa ${MAX_ICD_IMPORT_ROWS.toLocaleString("vi-VN")} dòng).`);
  const parsed = new Map<string, { name: string; chapter: string | null }>();
  const errors: string[] = [];
  let skipped = 0;
  data.forEach((row, index) => {
    const line = index + (hasHeader ? 2 : 1);
    const code = normalizeIcdCode(row[codeColumn] ?? "");
    const name = (row[nameColumn] ?? "").trim();
    const problem = !ICD_CODE_PATTERN.test(code) ? `mã “${code}” không đúng dạng ICD-10` : !name ? "thiếu tên bệnh" : name.length > 500 ? "tên bệnh quá 500 ký tự" : null;
    if (problem) { skipped += 1; if (errors.length < MAX_ERRORS_SHOWN) errors.push(`Dòng ${line}: ${problem}.`); return; }
    parsed.set(code, { name, chapter: chapterOf(code, chapters) });
  });
  if (parsed.size === 0) throw new IcdCsvError(`Không có dòng hợp lệ nào. ${errors[0] ?? ""}`.trim());
  return { rows: data.length, entries: [...parsed.entries()], skipped, errors };
}
