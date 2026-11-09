// Giờ lịch hẹn luôn hiểu theo giờ phòng khám (Asia/Ho_Chi_Minh, UTC+07:00, không có giờ mùa hè), không theo múi giờ trình duyệt.
// Form nhập "giờ treo tường" (YYYY-MM-DDTHH:mm); API dùng thời điểm ISO 8601 có offset.

export const CLINIC_UTC_OFFSET = "+07:00";
const CLINIC_OFFSET_MS = 7 * 3_600_000;

/** "2026-11-10T09:30" (giờ phòng khám) → "2026-11-10T09:30:00+07:00". */
export function clinicWallClockToIso(wallClock: string): string {
  return `${wallClock.slice(0, 16)}:00${CLINIC_UTC_OFFSET}`;
}

/** Thời điểm bất kỳ (ISO có offset hoặc Date) → "YYYY-MM-DDTHH:mm" theo giờ phòng khám. */
export function toClinicWallClock(instant: string | Date): string {
  const ms = typeof instant === "string" ? Date.parse(instant) : instant.getTime();
  return new Date(ms + CLINIC_OFFSET_MS).toISOString().slice(0, 16);
}

/** Chuỗi từ FullCalendar có thể là ngày thuần ("2026-11-01") khi xem tháng; quy về 00:00 giờ phòng khám. */
export function normalizeCalendarInstant(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00${CLINIC_UTC_OFFSET}` : value;
}

/** Chuỗi có offset hoặc Z thì giữ; thiếu thì coi là giờ phòng khám. */
export function ensureOffset(value: string): string {
  const normalized = normalizeCalendarInstant(value);
  return /(Z|[+-]\d{2}:\d{2})$/.test(normalized) ? normalized : `${normalized.length === 16 ? `${normalized}:00` : normalized}${CLINIC_UTC_OFFSET}`;
}

export function minutesBetween(startIso: string, endIso: string): number {
  return Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000);
}
