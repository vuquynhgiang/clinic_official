import { CLINIC_TIME_ZONE } from "./clinic-date";

/** Ngưỡng cảnh báo thời gian chờ khám (phút): từ WARN trở lên màu cảnh báo, từ DANGER trở lên màu nguy hiểm. */
export const QUEUE_WAIT_WARN_MINUTES = 15;
export const QUEUE_WAIT_DANGER_MINUTES = 30;

export type WaitTone = "normal" | "warn" | "danger";

/** Số phút nguyên đã trôi qua giữa hai mốc ISO (không âm: đồng hồ client lệch nhẹ không được ra số âm). */
export function minutesBetween(fromIso: string, to: Date | string): number {
  const end = typeof to === "string" ? new Date(to).getTime() : to.getTime();
  return Math.max(0, Math.floor((end - new Date(fromIso).getTime()) / 60_000));
}

export function waitTone(minutes: number): WaitTone {
  if (minutes >= QUEUE_WAIT_DANGER_MINUTES) return "danger";
  return minutes >= QUEUE_WAIT_WARN_MINUTES ? "warn" : "normal";
}

/** "5 phút", "1 giờ 05 phút". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ ${String(minutes % 60).padStart(2, "0")} phút`;
}

/** Giờ:phút theo giờ phòng khám, không phụ thuộc múi giờ máy. */
/** Giờ và ngày theo múi giờ phòng khám, vd "13:18 11/11/2026". */
export function formatClinicDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", hour12: false }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("day")}/${get("month")}/${get("year")}`;
}

export function formatClinicTime(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
