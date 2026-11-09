// Mốc ngày của bộ lọc báo cáo, tính theo "hôm nay" của phòng khám (YYYY-MM-DD). Tuần bắt đầu từ thứ Hai.

export const DATE_PRESETS = [
  "today", "yesterday", "this_week", "last_week", "this_month", "last_month", "this_quarter", "last_quarter", "this_year", "last_year",
  "last_7_days", "last_15_days", "last_30_days", "next_7_days", "next_15_days", "next_30_days",
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Hôm nay", yesterday: "Hôm qua", this_week: "Tuần này", last_week: "Tuần trước", this_month: "Tháng này", last_month: "Tháng trước",
  this_quarter: "Quý này", last_quarter: "Quý trước", this_year: "Năm nay", last_year: "Năm trước",
  last_7_days: "7 ngày qua", last_15_days: "15 ngày qua", last_30_days: "30 ngày qua", next_7_days: "7 ngày tới", next_15_days: "15 ngày tới", next_30_days: "30 ngày tới",
};

const toDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const fmt = (date: Date) => date.toISOString().slice(0, 10);
const shift = (value: string, days: number) => { const date = toDate(value); date.setUTCDate(date.getUTCDate() + days); return fmt(date); };
const monthStart = (year: number, month: number) => fmt(new Date(Date.UTC(year, month, 1)));
const monthEnd = (year: number, month: number) => fmt(new Date(Date.UTC(year, month + 1, 0)));

export type DateRange = { from: string; to: string };

export function resolveDatePreset(preset: DatePreset, today: string): DateRange {
  const date = toDate(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  const thisWeekStart = shift(today, -mondayOffset);
  const quarterStartMonth = Math.floor(month / 3) * 3;
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: shift(today, -1), to: shift(today, -1) };
    case "this_week": return { from: thisWeekStart, to: shift(thisWeekStart, 6) };
    case "last_week": return { from: shift(thisWeekStart, -7), to: shift(thisWeekStart, -1) };
    case "this_month": return { from: monthStart(year, month), to: monthEnd(year, month) };
    case "last_month": return { from: monthStart(year, month - 1), to: monthEnd(year, month - 1) };
    case "this_quarter": return { from: monthStart(year, quarterStartMonth), to: monthEnd(year, quarterStartMonth + 2) };
    case "last_quarter": return { from: monthStart(year, quarterStartMonth - 3), to: monthEnd(year, quarterStartMonth - 1) };
    case "this_year": return { from: monthStart(year, 0), to: monthEnd(year, 11) };
    case "last_year": return { from: monthStart(year - 1, 0), to: monthEnd(year - 1, 11) };
    case "last_7_days": return { from: shift(today, -6), to: today };
    case "last_15_days": return { from: shift(today, -14), to: today };
    case "last_30_days": return { from: shift(today, -29), to: today };
    case "next_7_days": return { from: today, to: shift(today, 6) };
    case "next_15_days": return { from: today, to: shift(today, 14) };
    case "next_30_days": return { from: today, to: shift(today, 29) };
  }
}
