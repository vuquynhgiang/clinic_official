import { z } from "zod";
import { BODY_SIDES, normalizeBodySites, validateBodySite } from "@/shared/body-regions";
import { clinicToday } from "@/shared/clinic-date";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { csvList } from "@/shared/query-list";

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

const BodySiteSchema = z.object({
  regionCode: z.string().trim().min(1, "Thiếu mã vùng cơ thể.").max(40, "Mã vùng cơ thể quá dài."),
  side: z.enum(BODY_SIDES, { error: "Bên không hợp lệ (LEFT, RIGHT hoặc NONE)." }).default("NONE"),
}).superRefine((site, context) => {
  const message = validateBodySite(site);
  if (message) context.addIssue({ code: "custom", message });
});
// Sắp theo thứ tự danh mục và bỏ trùng để lưu và so sánh ổn định.
const bodySiteList = z.array(BodySiteSchema).max(30, "Tối đa 30 vị trí cho mỗi lượt khám.").transform((sites) => normalizeBodySites(sites));
// Tạo: thiếu/null = chưa đánh dấu vị trí nào.
const bodySitesForCreate = z.preprocess((value) => value === null || value === undefined ? [] : value, bodySiteList);
// Sửa: thiếu field = giữ nguyên; mảng (kể cả rỗng) hoặc null = thay toàn bộ.
const bodySitesForUpdate = z.preprocess((value) => value === null ? [] : value, bodySiteList.optional());

/** Cân nặng (kg) một chữ số thập phân. Chuỗi được đổi thành số (chấp nhận dấu phẩy thập phân). */
const weightNumber = z.number({ message: "Cân nặng phải là số." }).min(0.1, "Cân nặng tối thiểu 0,1 kg.").max(500, "Cân nặng tối đa 500 kg.").transform((value) => Math.round(value * 10) / 10);
const toNumber = (value: unknown) => (typeof value === "string" ? Number(value.trim().replace(",", ".")) : value);
/** Tạo: trống là chưa ghi nhận. */
const weightValue = z.preprocess((value) => (value === "" || value === null || value === undefined ? undefined : toNumber(value)), weightNumber.optional());
/** Sửa: thiếu key giữ nguyên, null hoặc chuỗi trống xóa. */
const weightForUpdate = z.preprocess((value) => (value === "" ? null : toNumber(value)), weightNumber.nullable().optional());

/** Hình thức điều trị: mã MA_LOAI_KCB 2 chữ số (01 đến 13). Trống là chưa chọn. */
const treatmentFormCode = z.string().trim().regex(/^\d{2}$/, "Hình thức điều trị không hợp lệ.");
const treatmentFormForCreate = z.preprocess((value) => (value === "" || value === null ? undefined : value), treatmentFormCode.optional());
const treatmentFormForUpdate = z.preprocess((value) => (value === "" ? null : value), treatmentFormCode.nullable().optional());

/** Chẩn đoán theo ICD-10: tối đa 20 dòng, dòng đầu là chẩn đoán chính. */
const DiagnosisSchema = z.object({
  icdCode: z.string().transform((value) => value.replace(/\s+/g, "").toUpperCase()).pipe(z.string().regex(/^[A-Z]\d{2}(\.\d{1,2})?$/, "Mã ICD-10 không hợp lệ (ví dụ J00, M25.5).")),
  icdName: z.string().trim().min(1, "Nhập tên bệnh cho mã ICD-10.").max(500, "Tên bệnh tối đa 500 ký tự."),
  conclusion: z.preprocess((value) => (value === null || value === undefined ? "" : value), z.string().trim().max(2000, "Kết luận chẩn đoán tối đa 2.000 ký tự.")).default(""),
}).strict();
const diagnosisList = z.array(DiagnosisSchema).max(20, "Tối đa 20 chẩn đoán cho mỗi lượt khám.").superRefine((items, context) => {
  if (new Set(items.map((item) => item.icdCode)).size !== items.length) context.addIssue({ code: "custom", message: "Mã ICD-10 bị trùng trong danh sách chẩn đoán." });
});
const diagnosesForCreate = z.preprocess((value) => (value === null || value === undefined ? [] : value), diagnosisList);
const diagnosesForUpdate = z.preprocess((value) => (value === null ? [] : value), diagnosisList.optional());

const visitClinicalInput = {
  reasonForVisit: clinicalText("Lý do khám").default(""),
  symptoms: clinicalText("Triệu chứng").default(""),
  examFindings: clinicalText("Dấu hiệu khám").default(""),
  diagnosis: clinicalText("Chẩn đoán").default(""),
  conclusion: clinicalText("Kết luận").default(""),
  recommendation: clinicalText("Khuyến nghị").default(""),
  serviceFee: serviceFee.default(0),
  revisitDate: optionalClinicDate,
  weightKg: weightValue,
  treatmentForm: treatmentFormForCreate,
  diagnoses: diagnosesForCreate,
  bodySites: bodySitesForCreate,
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
  weightKg: weightForUpdate,
  treatmentForm: treatmentFormForUpdate,
  diagnoses: diagnosesForUpdate,
  bodySites: bodySitesForUpdate,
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
  /** Bộ lọc: cùng nhóm là HOẶC, khác nhóm là VÀ. Trạng thái "DRAFT,CONFIRMED"; khoảng thời gian theo ngày khám; tái khám "has" = có hẹn tái khám. */
  status: csvList(z.enum(["DRAFT", "CONFIRMED", "CANCELLED"])).default([]),
  period: z.enum(["today", "7d", "30d"]).optional(),
  revisit: z.enum(["has"]).optional(),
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

export function parsePatientId(input: unknown): string {
  const result = PatientIdSchema.safeParse(input);
  if (!result.success) throw new VisitDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã bệnh nhân không hợp lệ.");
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
    // Chỉ thêm khi có vị trí để hash của các lần gọi cũ (không có bodySites) giữ nguyên, không phá idempotency đã lưu.
    ...(input.bodySites.length > 0 ? { bodySites: input.bodySites } : {}),
  });
}

export function legacyVisitRequestHash(input: VisitInput, visitDate: string): string {
  return `${input.patientId}:${visitDate}`;
}
