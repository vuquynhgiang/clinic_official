import { z } from "zod";
import { CLINIC_TIME_ZONE, clinicToday, dateToDateOnly } from "@/shared/clinic-date";

export { CLINIC_TIME_ZONE };

export const alertSeveritySchema = z.enum(["EXPIRED", "TODAY", "WITHIN_30", "WITHIN_60", "WITHIN_90"]);
export type InventoryAlertSeverity = z.infer<typeof alertSeveritySchema>;

export const alertSeverityRank: Record<InventoryAlertSeverity, number> = {
  EXPIRED: 0,
  TODAY: 1,
  WITHIN_30: 2,
  WITHIN_60: 3,
  WITHIN_90: 4,
};

export const alertSeverityLabel: Record<InventoryAlertSeverity, string> = {
  EXPIRED: "Quá hạn",
  TODAY: "Hết hạn hôm nay",
  WITHIN_30: "Còn hạn ≤ 30 ngày",
  WITHIN_60: "Còn hạn ≤ 60 ngày",
  WITHIN_90: "Còn hạn ≤ 90 ngày",
};

export class InventoryAlertDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "INTERNAL_ERROR", message: string) {
    super(message);
    this.name = "InventoryAlertDomainError";
  }
}

export function clinicDateFor(value = new Date(), timeZone = CLINIC_TIME_ZONE): string {
  return clinicToday(value, timeZone);
}

export function dateOnlyFromDate(value: Date): string {
  return dateToDateOnly(value);
}

export function daysBetweenDateOnly(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.round((end - start) / 86_400_000);
}

export function daysUntilExpiry(expiryDate: Date, now = new Date()): number {
  return daysBetweenDateOnly(clinicDateFor(now), dateOnlyFromDate(expiryDate));
}

export function severityForDays(days: number): InventoryAlertSeverity | null {
  if (days < 0) return "EXPIRED";
  if (days === 0) return "TODAY";
  if (days <= 30) return "WITHIN_30";
  if (days <= 60) return "WITHIN_60";
  if (days <= 90) return "WITHIN_90";
  return null;
}

export const AcknowledgeAlertSchema = z.object({
  lotId: z.string().uuid().transform((value) => value.toLowerCase()),
  severity: alertSeveritySchema,
});

export function parseAcknowledgeAlert(input: unknown) {
  const result = AcknowledgeAlertSchema.safeParse(input);
  if (!result.success) throw new InventoryAlertDomainError("VALIDATION_ERROR", "Thông tin đánh dấu cảnh báo không hợp lệ.");
  return result.data;
}
