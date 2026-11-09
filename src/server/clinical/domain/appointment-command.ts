import { createHash } from "node:crypto";
import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { csvList } from "@/shared/query-list";

export const APPOINTMENT_STATUSES = ["BOOKED", "ARRIVED", "CANCELLED", "NO_SHOW"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const DEFAULT_APPOINTMENT_MINUTES = 30;
const MAX_ADVANCE_MS = 2 * 365 * 86_400_000;

const IdSchema = z.string().uuid("Mã không hợp lệ.");
/** Thời điểm ISO 8601 có offset (vd 2026-11-10T09:00:00+07:00 hoặc ...Z); không chấp nhận giờ không rõ múi giờ. */
const InstantSchema = z.string().trim().refine((value) => /(Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value)), "Thời điểm hẹn phải là ISO 8601 có múi giờ.").transform((value) => new Date(value));
const DurationSchema = z.number({ error: "Thời lượng phải là số phút." }).int("Thời lượng phải là số nguyên phút.").min(5, "Thời lượng tối thiểu 5 phút.").max(480, "Thời lượng tối đa 480 phút.");
const ReasonSchema = z.preprocess((value) => value === null ? "" : value, z.string().trim().max(1000, "Lý do hẹn tối đa 1.000 ký tự."));

export const AppointmentInputSchema = z.object({
  patientId: IdSchema,
  scheduledAt: InstantSchema,
  durationMinutes: DurationSchema.default(DEFAULT_APPOINTMENT_MINUTES),
  reason: ReasonSchema.default(""),
});
/** Sửa lịch BOOKED: thiếu field = giữ nguyên (partial update); không đổi bệnh nhân (muốn đổi thì hủy và tạo mới). */
export const AppointmentUpdateSchema = z.object({
  scheduledAt: InstantSchema.optional(),
  durationMinutes: DurationSchema.optional(),
  reason: ReasonSchema.optional(),
}).refine((value) => Object.values(value).some((field) => field !== undefined), "Không có thay đổi nào.");
export const AppointmentCancelSchema = z.object({ reason: z.string().trim().min(3, "Cần ghi lý do hủy lịch hẹn.").max(500, "Lý do hủy tối đa 500 ký tự.") });
export const AppointmentFilterSchema = z.object({
  from: InstantSchema,
  to: InstantSchema,
  patientId: IdSchema.optional(),
  status: csvList(z.enum(APPOINTMENT_STATUSES)).default([]),
  search: z.string().trim().max(200, "Từ khóa tìm kiếm tối đa 200 ký tự.").default(""),
}).refine((value) => value.to > value.from, "Khoảng thời gian không hợp lệ.").refine((value) => value.to.getTime() - value.from.getTime() <= 100 * 86_400_000, "Khoảng thời gian tối đa 100 ngày.");

export type AppointmentInput = z.infer<typeof AppointmentInputSchema>;
export type AppointmentUpdate = z.infer<typeof AppointmentUpdateSchema>;
export type AppointmentFilter = z.infer<typeof AppointmentFilterSchema>;

export class AppointmentDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("AppointmentDomainError") {}

function parse<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppointmentDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
export const parseAppointmentInput = (input: unknown, now = new Date()) => {
  const parsed = parse(AppointmentInputSchema, input, "Thông tin lịch hẹn không hợp lệ.");
  assertSchedulable(parsed.scheduledAt, now);
  return parsed;
};
export const parseAppointmentUpdate = (input: unknown, now = new Date()) => {
  const parsed = parse(AppointmentUpdateSchema, input, "Thông tin sửa lịch hẹn không hợp lệ.");
  if (parsed.scheduledAt) assertSchedulable(parsed.scheduledAt, now);
  return parsed;
};
export const parseAppointmentCancel = (input: unknown) => parse(AppointmentCancelSchema, input, "Cần ghi lý do hủy lịch hẹn.");
export const parseAppointmentFilter = (input: unknown) => parse(AppointmentFilterSchema, input, "Bộ lọc lịch hẹn không hợp lệ.");
export const parseAppointmentId = (input: unknown) => parse(IdSchema, input, "Mã lịch hẹn không hợp lệ.");

function assertSchedulable(scheduledAt: Date, now: Date) {
  if (scheduledAt.getTime() - now.getTime() > MAX_ADVANCE_MS) throw new AppointmentDomainError("VALIDATION_ERROR", "Chỉ đặt lịch hẹn trong vòng 2 năm tới.");
}

export function appointmentRequestHash(input: AppointmentInput): string {
  return createHash("sha256").update(JSON.stringify({ patientId: input.patientId, scheduledAt: input.scheduledAt.toISOString(), durationMinutes: input.durationMinutes, reason: input.reason })).digest("hex");
}
