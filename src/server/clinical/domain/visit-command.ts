import { z } from "zod";

const VisitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.");
const PatientIdSchema = z.string().uuid("Mã bệnh nhân không hợp lệ.");
const ClinicDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày khám không hợp lệ.").refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Ngày khám không hợp lệ.");

export const VisitInputSchema = z.object({
  patientId: PatientIdSchema,
  visitDate: z.preprocess((value) => value === "" || value === null || value === undefined ? undefined : value, ClinicDateSchema.optional()),
});

export const VisitUpdateInputSchema = z.object({ patientId: PatientIdSchema, visitDate: ClinicDateSchema });

export const VisitFilterSchema = z.object({
  search: z.string().trim().max(200, "Từ khóa tìm kiếm tối đa 200 ký tự.").default(""),
  page: z.coerce.number().int().safe().positive().default(1),
  pageSize: z.coerce.number().int().safe().positive().max(100).default(10),
});

export type VisitInput = z.infer<typeof VisitInputSchema>;
export type VisitUpdateInput = z.infer<typeof VisitUpdateInputSchema>;
export type VisitFilter = z.infer<typeof VisitFilterSchema>;

export class VisitDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(message);
    this.name = "VisitDomainError";
  }
}

export function parseVisitInput(input: unknown): VisitInput {
  const result = VisitInputSchema.safeParse(input);
  if (!result.success) throw new VisitDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Thông tin lượt khám không hợp lệ.");
  return result.data;
}

export function parseVisitUpdateInput(input: unknown): VisitUpdateInput {
  const result = VisitUpdateInputSchema.safeParse(input);
  if (!result.success) throw new VisitDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Thông tin chỉnh sửa lượt khám không hợp lệ.");
  return result.data;
}

export function parseVisitFilter(input: unknown): VisitFilter {
  const result = VisitFilterSchema.safeParse(input);
  if (!result.success) throw new VisitDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Bộ lọc lượt khám không hợp lệ.");
  return result.data;
}

export function parseVisitId(input: unknown): string {
  const result = VisitIdSchema.safeParse(input);
  if (!result.success) throw new VisitDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}

export function clinicTodayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(now);
}

export function visitRequestHash(input: VisitInput, visitDate: string): string {
  return `${input.patientId}:${visitDate}`;
}
