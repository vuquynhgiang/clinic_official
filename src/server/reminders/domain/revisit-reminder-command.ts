import { CLINIC_TIME_ZONE, clinicToday, dateOnlyToDate, dateToDateOnly } from "@/shared/clinic-date";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export { CLINIC_TIME_ZONE };

export type RevisitReminderGroup = "DUE_TODAY" | "OVERDUE";

export class RevisitReminderDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "INTERNAL_ERROR">("RevisitReminderDomainError") {}

export function clinicDateFor(value = new Date(), timeZone = CLINIC_TIME_ZONE): string {
  return clinicToday(value, timeZone);
}

export function dateOnlyFromDate(value: Date): string {
  return dateToDateOnly(value);
}

/** Ngày nhắc = ngày hẹn tái khám trừ 2 ngày (so sánh thuần theo ngày lịch, không qua giờ). */
export function reminderDateFor(revisitDate: string): string {
  const date = dateOnlyToDate(revisitDate);
  date.setUTCDate(date.getUTCDate() - 2);
  return dateToDateOnly(date);
}

/**
 * Nhóm của một lịch tái khám so với ngày phòng khám hiện tại (so sánh chuỗi "YYYY-MM-DD", an toàn vì cùng định dạng cố định).
 * D64: "cần nhắc" từ ngày nhắc (hẹn trừ 2) tới hết ngày hẹn, để hôm nghỉ không làm lỡ nhắc; qua ngày hẹn mới là quá hạn.
 */
export function groupForRevisit(revisitDate: string, clinicDate: string): RevisitReminderGroup | null {
  if (revisitDate < clinicDate) return "OVERDUE";
  if (reminderDateFor(revisitDate) <= clinicDate) return "DUE_TODAY";
  return null;
}
