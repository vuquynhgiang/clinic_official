import { dateToDateOnly } from "@/shared/clinic-date";

function toDateOnly(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return dateToDateOnly(date);
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function fullYear(yy: number): number {
  return 2000 + yy;
}

/**
 * Đổi HSD in trên hóa đơn sang YYYY-MM-DD. Hỗ trợ ddMMyy (230428), dd/MM/yy(yy), MM/yy(yy).
 * HSD chỉ có tháng/năm được hiểu là ngày cuối tháng. Không hợp lệ thì trả null.
 */
export function parseExpiryRaw(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const compact = /^(\d{2})(\d{2})(\d{2})$/.exec(value);
  if (compact) return toDateOnly(fullYear(Number(compact[3])), Number(compact[2]), Number(compact[1]));
  const full = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value);
  if (full) {
    const year = full[3].length === 2 ? fullYear(Number(full[3])) : Number(full[3]);
    return toDateOnly(year, Number(full[2]), Number(full[1]));
  }
  const monthYear = /^(\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value);
  if (monthYear) {
    const year = monthYear[2].length === 2 ? fullYear(Number(monthYear[2])) : Number(monthYear[2]);
    const month = Number(monthYear[1]);
    return month >= 1 && month <= 12 ? toDateOnly(year, month, lastDayOfMonth(year, month)) : null;
  }
  return null;
}
