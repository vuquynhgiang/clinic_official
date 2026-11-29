// Quy ước ngày giờ (xem AGENTS.md):
// - Thời điểm (timestamptz) luôn là UTC; client tự hiển thị theo giờ local.
// - Ngày lịch (@db.Date) là chuỗi "YYYY-MM-DD" không timezone. Khi đi qua Prisma,
//   ngày lịch được biểu diễn bằng Date lúc 00:00 UTC và chỉ đọc bằng getUTC*/toISOString.
// - "Hôm nay"/ngày nghiệp vụ do backend xác định theo timezone phòng khám, không theo client.

export const CLINIC_TIME_ZONE = "Asia/Ho_Chi_Minh";

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày lịch hiện tại ("YYYY-MM-DD") theo timezone phòng khám. */
export function clinicToday(now = new Date(), timeZone = CLINIC_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Kiểm tra chuỗi "YYYY-MM-DD" và ngày có thật (loại 2026-02-30). */
export function isDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_ONLY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Ngày lịch → Date 00:00 UTC để ghi vào cột @db.Date. */
export function dateOnlyToDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Date đọc từ cột @db.Date (00:00 UTC) → "YYYY-MM-DD". */
export function dateToDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Hiển thị ngày lịch (chuỗi "YYYY-MM-DD" hoặc ISO 00:00 UTC) theo vi-VN, không bị lệch theo timezone trình duyệt. */
export function formatDateOnlyVi(value: string | null | undefined): string {
  const dateOnly = value?.slice(0, 10);
  return dateOnly && isDateOnly(dateOnly) ? new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC" }).format(dateOnlyToDate(dateOnly)) : "—";
}

/** Ngày lịch hiện tại theo timezone phòng khám, dạng Date 00:00 UTC cho @db.Date. */
export function clinicTodayDate(now = new Date()): Date {
  return dateOnlyToDate(clinicToday(now));
}

/** Offset của timezone tại một thời điểm, dạng "+07:00". */
function zoneOffset(at: Date, timeZone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const match = /GMT([+-]\d{2}):?(\d{2})?/.exec(name);
  return match ? `${match[1]}:${match[2] ?? "00"}` : "+00:00";
}

/**
 * Khoảng thời điểm [start, end) của một ngày lịch "YYYY-MM-DD" theo timezone phòng khám, để lọc cột timestamptz (vd giờ bán thuốc).
 * Offset lấy theo đúng ngày đó (đúng cả với timezone có giờ mùa hè), không viết cứng "+07:00".
 */
export function clinicDayRange(date: string, timeZone = CLINIC_TIME_ZONE): { start: Date; end: Date } {
  // Offset lấy tại chính thời điểm 00:00 địa phương (đoán bằng offset lúc 00:00 UTC rồi tính lại một lần), để ngày đổi giờ mùa hè vẫn đúng.
  const startOf = (day: string) => {
    const guess = new Date(`${day}T00:00:00${zoneOffset(new Date(`${day}T00:00:00Z`), timeZone)}`);
    return new Date(`${day}T00:00:00${zoneOffset(guess, timeZone)}`);
  };
  const next = dateOnlyToDate(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return { start: startOf(date), end: startOf(dateToDateOnly(next)) };
}
