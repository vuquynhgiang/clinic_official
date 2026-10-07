const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

// Ngày lịch (YYYY-MM-DD) là chuỗi không timezone — đọc/sinh chuỗi bằng UTC để không lệch
// theo múi giờ thiết bị, cùng quy ước với backend (xem src/shared/clinic-date.ts).
export function lastNDaysUtc(anchorIsoDate: string, count: number): { iso: string; label: string }[] {
  const anchor = new Date(`${anchorIsoDate}T00:00:00.000Z`);
  const result: { iso: string; label: string }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(anchor.getTime() - i * 86_400_000);
    result.push({ iso: date.toISOString().slice(0, 10), label: WEEKDAY_LABELS[date.getUTCDay()] });
  }
  return result;
}
