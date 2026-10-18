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

// "Hôm nay" là ngày nghiệp vụ theo CLINIC_TIME_ZONE do backend xác định (AGENTS.md), không phải giờ máy.
// Giá trị được nạp một lần khi vào app (xem (tabs)/_layout.tsx); chưa có thì tạm dùng ngày của máy.
let clinicToday: string | null = null;
export function setClinicToday(value: string) { clinicToday = value.slice(0, 10); }
export function todayDateOnly(): string {
  if (clinicToday) return clinicToday;
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function addCalendarDays(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
}
export function addCalendarMonths(dateOnly: string, months: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  // Kẹp ngày vào tháng đích: 31/1 + 1 tháng = 28 (29)/2, không tràn sang tháng sau.
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  const result = new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, "0")}-${String(result.getUTCDate()).padStart(2, "0")}`;
}

export function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
export function formatVnd(value: number) {
  return `${value.toLocaleString("vi-VN")} đ`;
}

