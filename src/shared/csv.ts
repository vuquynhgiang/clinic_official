/** Ô CSV an toàn: thêm dấu ' trước giá trị bắt đầu bằng = + - @ (chống chèn công thức) và đặt trong ngoặc kép khi cần. */
export function csvCell(value: string | number | null): string {
  const rawText = value === null ? "" : String(value);
  const text = typeof value === "string" && /^[=+\-@]/.test(rawText) ? `'${rawText}` : rawText;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
