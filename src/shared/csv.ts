/** Ô CSV an toàn: thêm dấu ' trước giá trị bắt đầu bằng = + - @ (chống chèn công thức) và đặt trong ngoặc kép khi cần. */
export function csvCell(value: string | number | null): string {
  const rawText = value === null ? "" : String(value);
  const text = typeof value === "string" && /^[=+\-@]/.test(rawText) ? `'${rawText}` : rawText;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Đọc CSV (RFC 4180): ngoặc kép, dấu phân cách là phẩy, chấm phẩy hoặc tab (tự nhận theo dòng đầu), bỏ BOM, dòng trống bị bỏ qua. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].map((candidate) => ({ candidate, count: firstLine.split(candidate).length })).sort((a, b) => b.count - a.count)[0].candidate;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') { if (text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false; } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}
