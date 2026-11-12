import { z } from "zod";
import { DOSE_SLOT_KEYS, MEAL_RELATION_KEYS } from "@/shared/national-prescription";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const uuid = (label: string) => z.string().uuid(`${label} không hợp lệ.`).transform((value) => value.toLowerCase());

const positiveInteger = (label: string) => z.preprocess((value) => {
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return value;
}, z.number().int(`${label} phải là số nguyên.`).positive(`${label} phải là số nguyên dương.`).max(2147483647, `${label} vượt quá giới hạn.`));

const noteText = z.preprocess(
  (value) => (value === null || value === undefined ? "" : value),
  z.string().trim().max(500, "Ghi chú tối đa 500 ký tự."),
).default("");

const optionalNonNegativeInteger = (label: string) => z.preprocess((value) => {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "string") return Number(value);
  return value;
}, z.number().int(`${label} phải là số nguyên.`).nonnegative(`${label} không được âm.`).max(2147483647, `${label} vượt quá giới hạn.`).optional());

// Liều có cấu trúc: thiếu key = giữ nguyên, null hoặc "" = xóa (cùng quy ước partial-update của các trường quốc gia khác).
const optionalDoseField = (schema: z.ZodNumber) => z.preprocess((value) => {
  if (value === "") return null;
  if (typeof value === "string") return Number(value);
  return value;
}, schema.nullable().optional());

const DoseSlotSchema = z.object({
  slot: z.enum(DOSE_SLOT_KEYS, { message: "Buổi uống không hợp lệ." }),
  dose: z.preprocess((value) => (typeof value === "string" ? Number(value) : value), z.number("Liều từng buổi phải là số.").positive("Liều từng buổi phải lớn hơn 0.").max(9999, "Liều từng buổi quá lớn.")
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, "Liều từng buổi tối đa 2 chữ số thập phân.")),
}).strict();

export const PrescriptionLineInputSchema = z.object({
  medicineId: uuid("Mã thuốc"),
  quantityBase: positiveInteger("Số lượng đơn vị cơ sở"),
  notes: noteText,
  unitPrice: optionalNonNegativeInteger("Đơn giá"),
  // Mua ngoài: thiếu = không đổi (khi tạo dòng thì là false). Giữ đúng quy ước partial-update để client cũ/mobile
  // chưa biết trường này không vô tình xóa cờ khi sửa dòng.
  dosePerTime: optionalDoseField(z.number("Liều mỗi lần phải là số.").positive("Liều mỗi lần phải lớn hơn 0.").max(9999, "Liều mỗi lần quá lớn.").refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, "Liều mỗi lần tối đa 2 chữ số thập phân.")),
  timesPerDay: optionalDoseField(z.number("Số lần mỗi ngày phải là số.").int("Số lần mỗi ngày phải là số nguyên.").min(1, "Số lần mỗi ngày tối thiểu là 1.").max(24, "Số lần mỗi ngày tối đa là 24.")),
  days: optionalDoseField(z.number("Số ngày dùng phải là số.").int("Số ngày dùng phải là số nguyên.").min(1, "Số ngày dùng tối thiểu là 1.").max(365, "Số ngày dùng tối đa là 365.")),
  externalPurchase: z.preprocess((value) => value === null ? undefined : value, z.boolean("Mua ngoài phải là true hoặc false.").optional()),
  // Lịch uống theo buổi: thiếu key = giữ nguyên, null hoặc [] = xóa. Có lịch thì liều đều (liều mỗi lần, số lần) bị xóa để chỉ còn một nguồn.
  doseSchedule: z.preprocess((value) => (value === "" ? null : value), z.array(DoseSlotSchema).max(4, "Tối đa 4 buổi uống.").refine((slots) => new Set(slots.map((slot) => slot.slot)).size === slots.length, "Mỗi buổi chỉ khai báo một lần.").nullable().optional()),
  mealRelation: z.preprocess((value) => (value === "" ? null : value), z.enum(MEAL_RELATION_KEYS, { message: "Quan hệ với bữa ăn không hợp lệ." }).nullable().optional()),
  asNeeded: z.preprocess((value) => (value === null ? undefined : value), z.boolean("Dùng khi cần phải là true hoặc false.").optional()),
}).superRefine((value, context) => {
  if (value.doseSchedule && value.doseSchedule.length > 0 && (value.dosePerTime != null || value.timesPerDay != null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["doseSchedule"], message: "Chọn liều đều (liều mỗi lần × số lần) hoặc lịch theo buổi, không dùng cả hai." });
  }
});

export type PrescriptionLineInput = z.infer<typeof PrescriptionLineInputSchema>;

export class PrescriptionDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("PrescriptionDomainError") {}

export function parsePrescriptionLineInput(input: unknown) {
  const result = PrescriptionLineInputSchema.safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Dòng toa thuốc không hợp lệ.");
  return result.data;
}

export function parsePrescriptionLineId(input: unknown) {
  const result = uuid("Mã dòng toa").safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã dòng toa không hợp lệ.");
  return result.data;
}

export function parseVisitIdForPrescription(input: unknown) {
  const result = uuid("Mã lượt khám").safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}
