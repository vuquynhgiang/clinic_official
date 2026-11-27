import ExcelJS from "exceljs";

/**
 * Đọc bảng dữ liệu từ file người dùng tải lên (.xlsx hoặc .csv) thành các dòng `{ cột: giá trị }`, khớp cột theo TÊN (tiếng Việt,
 * có dấu hay không dấu, hoa thường, bỏ dấu `*`) chứ không theo vị trí, để người dùng đổi thứ tự hay thêm cột riêng vẫn đọc được.
 * Chỉ đọc sheet đầu tiên; dòng đầu là tiêu đề; dòng trống bị bỏ qua.
 */

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2_000;

export type CellValue = string | number | boolean | Date | null;
export type ImportRow = { rowNumber: number; cells: Record<string, CellValue> };
export type ImportTable = { headers: string[]; rows: ImportRow[] };

export class ImportFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFileError";
  }
}

/** "Họ và tên *" -> "ho va ten": bỏ dấu, hoa thường, ký tự đánh dấu bắt buộc và khoảng trắng thừa. */
export function normalizeHeader(value: string): string {
  return value
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[*()]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

export async function readImportTable(data: Buffer, fileName: string): Promise<ImportTable> {
  if (data.length === 0) throw new ImportFileError("File trống.");
  if (data.length > MAX_IMPORT_BYTES) throw new ImportFileError("File quá lớn (tối đa 5 MB).");
  const lower = fileName.toLowerCase();
  const grid = lower.endsWith(".csv") ? parseCsv(data) : lower.endsWith(".xlsx") ? await readXlsx(data) : null;
  if (!grid) throw new ImportFileError("Chỉ nhận file .xlsx hoặc .csv.");
  const [headerRow, ...body] = grid;
  const headers = (headerRow ?? []).map((cell) => (cell === null ? "" : String(cell).trim()));
  if (headers.every((header) => !header)) throw new ImportFileError("Không thấy dòng tiêu đề ở dòng đầu tiên.");
  const rows: ImportRow[] = [];
  body.forEach((cells, index) => {
    if (cells.every((cell) => cell === null || (typeof cell === "string" && !cell.trim()))) return;
    const record: Record<string, CellValue> = {};
    headers.forEach((header, column) => { if (header) record[header] = cells[column] ?? null; });
    rows.push({ rowNumber: index + 2, cells: record });
  });
  if (rows.length === 0) throw new ImportFileError("File chưa có dòng dữ liệu nào.");
  if (rows.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Mỗi lần nhập tối đa ${MAX_IMPORT_ROWS.toLocaleString("vi-VN")} dòng.`);
  return { headers, rows };
}

async function readXlsx(data: Buffer): Promise<CellValue[][]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new ImportFileError("Không đọc được file Excel. Hãy lưu lại dạng .xlsx rồi thử lại.");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new ImportFileError("File Excel không có sheet nào.");
  const grid: CellValue[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values: CellValue[] = [];
    for (let column = 1; column <= sheet.columnCount; column++) values.push(cellValue(row.getCell(column).value));
    grid[rowNumber - 1] = values;
  });
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  return grid;
}

/** Giá trị ô của ExcelJS về dạng đơn giản: công thức lấy kết quả, chữ định dạng/siêu liên kết lấy phần chữ. */
function cellValue(value: ExcelJS.CellValue): CellValue {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") {
    if ("result" in value) return cellValue(value.result as ExcelJS.CellValue);
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value) return String(value.text);
  }
  return String(value);
}

/** CSV UTF-8 (có hay không BOM), phân cách bằng dấu phẩy hoặc chấm phẩy (Excel bản tiếng Việt hay lưu bằng chấm phẩy). */
export function parseCsv(data: Buffer): CellValue[][] {
  let text = data.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: CellValue[][] = [];
  let row: CellValue[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) { row.push(field === "" ? null : field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field === "" ? null : field);
      rows.push(row);
      row = []; field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) { row.push(field === "" ? null : field); rows.push(row); }
  return rows;
}
