import { z } from "zod";
import { clinicToday } from "@/shared/clinic-date";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const VisitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.");
const PatientIdSchema = z.string().uuid("Mã bệnh nhân không hợp lệ.");
const ClinicDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày khám không hợp lệ.").refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Ngày khám không hợp lệ.");

const clinicalText = (label: string, max = 5000) => z.preprocess(
  (value) => value === null ? "" : value,
  z.string().trim().max(max, `${label} tối đa ${max.toLocaleString("vi-VN")} ký tự.`),
);
const optionalClinicalText = (label: string, max = 5000) => z.preprocess(
  (value) => value === null ? "" : value,
  z.string().trim().max(max, `${label} tối đa ${max.toLocaleString("vi-VN")} ký tự.`).optional(),
);
const serviceFeeValue = z.union([z.number(), z.string()]).transform((value, context) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    context.addIssue({ code: "custom", message: "Phí dịch vụ phải là số nguyên VND." });
    return z.NEVER;
  }
  if (parsed < 0) {
    context.addIssue({ code: "custom", message: "Phí dịch vụ không được âm." });
    return z.NEVER;
  }
  if (parsed > 2147483647) {
    context.addIssue({ code: "custom", message: "Phí dịch vụ vượt quá giới hạn." });
    return z.NEVER;
  }
  if (parsed % 1000 !== 0) {
    context.addIssue({ code: "custom", message: "Phí dịch vụ phải tăng theo bước 1.000 VND." });
    return z.NEVER;
  }
  return parsed;
});
const serviceFee = z.preprocess((value) => value === "" || value === null ? 0 : value, serviceFeeValue);
const optionalServiceFee = z.preprocess((value) => value === "" || value === null ? undefined : value, serviceFeeValue.optional());

// Tạo mới: "" hoặc thiếu đều nghĩa là không hẹn tái khám (undefined, không lưu).
const optionalClinicDate = z.preprocess((value) => value === "" || value === null || value === undefined ? undefined : value, ClinicDateSchema.optional());
// Sửa: thiếu field (undefined) = giữ nguyên giá trị cũ (partial update); null tường minh = xóa ngày hẹn.
// Phải phân biệt được 3 trạng thái nên không coerce "" về undefined như optionalClinicDate.
const nullableClinicDateForUpdate = z.preprocess((value) => value === "" ? null : value, ClinicDateSchema.nullable().optional());

const visitClinicalInput = {
  reasonForVisit: clinicalText("Lý do khám").default(""),
  symptoms: clinicalText("Triệu chứng").default(""),
  examFindings: clinicalText("Dấu hiệu khám").default(""),
  diagnosis: clinicalText("Chẩn đoán").default(""),
  conclusion: clinicalText("Kết luận").default(""),
  recommendation: clinicalText("Khuyến nghị").default(""),
  serviceFee: serviceFee.default(0),
  revisitDate: optionalClinicDate,
};

const visitClinicalUpdateInput = {
  reasonForVisit: optionalClinicalText("Lý do khám"),
  symptoms: optionalClinicalText("Triệu chứng"),
  examFindings: optionalClinicalText("Dấu hiệu khám"),
  diagnosis: optionalClinicalText("Chẩn đoán"),
  conclusion: optionalClinicalText("Kết luận"),
  recommendation: optionalClinicalText("Khuyến nghị"),
  serviceFee: optionalServiceFee,
  revisitDate: nullableClinicDateForUpdate,
};

export const VisitInputSchema = z.object({
  patientId: PatientIdSchema,
  visitDate: z.preprocess((value) => value === "" || value === null || value === undefined ? undefined : value, ClinicDateSchema.optional()),
  ...visitClinicalInput,
});

export const VisitUpdateInputSchema = z.object({ patientId: PatientIdSchema, visitDate: ClinicDateSchema, ...visitClinicalUpdateInput });

export const VisitFilterSchema = z.object({
  search: z.string().trim().max(200, "Từ khóa tìm kiếm tối đa 200 ký tự.").default(""),
  patientId: PatientIdSchema.optional(),
  page: z.coerce.number().int().safe().positive().default(1),
  pageSize: z.coerce.number().int().safe().positive().max(100).default(10),
});

export type VisitInput = z.infer<typeof VisitInputSchema>;
export type VisitUpdateInput = z.infer<typeof VisitUpdateInputSchema>;
export type VisitFilter = z.infer<typeof VisitFilterSchema>;

export class VisitDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("VisitDomainError") {}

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
  return clinicToday(now);
}

export function visitRequestHash(input: VisitInput, visitDate: string): string {
  return JSON.stringify({
    patientId: input.patientId,
    visitDate,
    reasonForVisit: input.reasonForVisit,
    symptoms: input.symptoms,
    examFindings: input.examFindings,
    diagnosis: input.diagnosis,
    conclusion: input.conclusion,
    recommendation: input.recommendation,
    serviceFee: input.serviceFee,
    revisitDate: input.revisitDate ?? null,
  });
}

export function legacyVisitRequestHash(input: VisitInput, visitDate: string): string {
  return `${input.patientId}:${visitDate}`;
}
