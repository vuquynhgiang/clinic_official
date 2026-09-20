import { z } from "zod";

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const dateOnly = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải theo dạng YYYY-MM-DD")
  .refine((value) => {
    const parsed = Date.parse(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
  }, "Ngày không tồn tại.");

export const stockReportStatusSchema = z.preprocess((value) => {
  if (typeof value !== "string" || value.trim() === "") return "ALL";
  return value.trim().toUpperCase().replaceAll("-", "_");
}, z.enum(["ALL", "ACTIVE", "INACTIVE", "LOW_STOCK", "EXPIRING", "EXPIRED", "ZERO_STOCK"]));

export const StockReportFilterSchema = z.object({
  medicineId: uuid.optional(),
  lotId: uuid.optional(),
  location: z.string().trim().max(200).optional(),
  status: stockReportStatusSchema.default("ALL"),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  page: z.coerce.number().int().positive().max(100000).default(1),
  pageSize: z.coerce.number().int().positive().max(100000).default(20),
});

export type StockReportFilter = z.infer<typeof StockReportFilterSchema> & { locationId?: string };

const CLINIC_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const CLINIC_DAY_MS = 24 * 60 * 60 * 1000;

export function clinicDayStartUtc(dateOnlyValue: string): Date {
  return new Date(Date.parse(`${dateOnlyValue}T00:00:00.000Z`) - CLINIC_UTC_OFFSET_MS);
}

export function clinicDayEndUtc(dateOnlyValue: string): Date {
  return new Date(clinicDayStartUtc(dateOnlyValue).getTime() + CLINIC_DAY_MS);
}

export class InventoryReportDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND", message: string) {
    super(message);
    this.name = "InventoryReportDomainError";
  }
}

export function parseLocationReference(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const reference = value.startsWith("LOC:") ? value.slice(4) : value;
  const parsed = uuid.safeParse(reference);
  if (!parsed.success) throw new InventoryReportDomainError("VALIDATION_ERROR", "Mã vị trí phải là LOC:<id> hoặc UUID hợp lệ.");
  return parsed.data;
}

export function parseStockReportFilter(input: unknown): StockReportFilter {
  const result = StockReportFilterSchema.safeParse(input);
  if (!result.success) throw new InventoryReportDomainError("VALIDATION_ERROR", "Bộ lọc báo cáo tồn không hợp lệ.");
  if (result.data.from && result.data.to && result.data.from > result.data.to) throw new InventoryReportDomainError("VALIDATION_ERROR", "Khoảng thời gian báo cáo không hợp lệ.");
  return { ...result.data, locationId: parseLocationReference(result.data.location) };
}
