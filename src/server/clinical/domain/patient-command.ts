import { z } from "zod";
import { clinicToday, dateToDateOnly } from "@/shared/clinic-date";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { csvList } from "@/shared/query-list";
import { HEALTH_ID_PATTERN, isValidInsuranceNumber, NATIONAL_ID_PATTERN, normalizeInsuranceNumber } from "@/shared/patient-identifiers";

// Trường mới của đơn thuốc quốc gia: thiếu key nghĩa là giữ nguyên giá trị đã lưu (client cũ, app mobile không biết các trường này), chuỗi trống hoặc null là xóa.
const blankToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);
const identifier = (label: string, pattern: RegExp, message: string) => z.preprocess(blankToNull, z.string().trim().refine((value) => pattern.test(value), `${label} ${message}`).nullable().optional());
const guardianText = (label: string, max: number) => z.preprocess(blankToNull, z.string().trim().max(max, `${label} tối đa ${max} ký tự.`).nullable().optional());

export const PatientGenderSchema = z.enum(["Nam", "Nữ", "Khác", "Chưa xác định"]);
export const PatientInputSchema = z.object({
  fullName: z.string().trim().min(1, "Họ tên là bắt buộc.").max(200, "Họ tên tối đa 200 ký tự."),
  gender: PatientGenderSchema,
  birthDate: z.preprocess((value) => value === "" || value === null ? null : value, z.coerce.date().nullable().optional()),
  birthYear: z.preprocess((value) => value === "" || value === null ? null : value, z.coerce.number().int("Năm sinh phải là số nguyên.").nullable().optional()),
  phoneRaw: z.preprocess((value) => typeof value === "string" && value.trim() === "" ? null : value, z.string().max(50, "Số điện thoại tối đa 50 ký tự.").nullable().optional()),
  address: z.preprocess((value) => typeof value === "string" && value.trim() === "" ? null : value, z.string().trim().max(2000, "Địa chỉ tối đa 2.000 ký tự.").nullable().optional()),
  provinceId: z.preprocess((value) => value === "" || value === null ? null : value, z.string().uuid("Tỉnh không hợp lệ.").nullable().optional()),
  wardId: z.preprocess((value) => value === "" || value === null ? null : value, z.string().uuid("Xã/phường không hợp lệ.").nullable().optional()),
  notes: z.preprocess((value) => typeof value === "string" && value.trim() === "" ? null : value, z.string().trim().max(4000, "Ghi chú tối đa 4.000 ký tự.").nullable().optional()),
  nationalId: identifier("Số định danh cá nhân (CCCD)", NATIONAL_ID_PATTERN, "gồm đúng 12 chữ số."),
  healthId: identifier("Mã định danh y tế", HEALTH_ID_PATTERN, "gồm đúng 10 ký tự chữ hoặc số."),
  insuranceNumber: z.preprocess((value) => (typeof value === "string" ? (value.trim() === "" ? null : normalizeInsuranceNumber(value)) : value), z.string().refine(isValidInsuranceNumber, "Số thẻ BHYT gồm 10 chữ số (thẻ mới) hoặc 15 ký tự (thẻ cũ: 2 chữ, 1 số mức hưởng từ 1 đến 5, 2 số tỉnh, 10 số BHXH).").nullable().optional()),
  guardianName: guardianText("Họ tên người giám hộ", 200),
  guardianPhone: guardianText("Số điện thoại người giám hộ", 50),
  guardianAddress: guardianText("Địa chỉ người giám hộ", 500),
}).superRefine((value, context) => {
  if (value.birthDate != null && value.birthYear != null) context.addIssue({ code: z.ZodIssueCode.custom, path: ["birthDate"], message: "Chỉ nhập ngày sinh hoặc năm sinh." });
  if (value.birthDate != null) {
    const birthDate = dateToDateOnly(value.birthDate);
    if (birthDate > clinicToday()) context.addIssue({ code: z.ZodIssueCode.custom, path: ["birthDate"], message: "Ngày sinh không được ở tương lai." });
  }
  if (value.birthYear != null && (value.birthYear < 1900 || value.birthYear > Number(clinicToday().slice(0, 4)))) context.addIssue({ code: z.ZodIssueCode.custom, path: ["birthYear"], message: "Năm sinh không hợp lệ." });
});

export const PatientFilterSchema = z.object({
  search: z.string().trim().max(200, "Từ khóa tìm kiếm tối đa 200 ký tự.").default(""),
  /** Bộ lọc: cùng nhóm là HOẶC, khác nhóm là VÀ. Giới tính "a,b"; SĐT "has" (có) / "none" (chưa có), chọn cả hai = không lọc. */
  gender: csvList(PatientGenderSchema).default([]),
  phone: csvList(z.enum(["has", "none"])).default([]),
  /** D65: "active" (mặc định khi không truyền) / "inactive"; chọn cả hai = mọi hồ sơ. */
  state: csvList(z.enum(["active", "inactive"])).default([]),
  /** Sắp xếp theo cột; không truyền = mới tạo trước. */
  sort: z.enum(["patientCode", "fullName", "phoneRaw", "gender", "birth"]).optional(),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().safe().positive().default(1),
  pageSize: z.coerce.number().int().safe().positive().max(100).default(20),
});

export type PatientGender = z.infer<typeof PatientGenderSchema>;
export type PatientInput = z.infer<typeof PatientInputSchema>;
export type PatientFilter = z.infer<typeof PatientFilterSchema>;

const PatientIdSchema = z.string().uuid("Mã hồ sơ không hợp lệ.");

/** D65: ngừng hồ sơ cần lý do (3–500 ký tự); dùng lại thì không cần. */
export const PatientStatusSchema = z.discriminatedUnion("active", [
  z.object({ active: z.literal(false), reason: z.string({ error: "Nhập lý do ngừng hồ sơ." }).trim().min(3, "Nhập lý do ngừng hồ sơ (tối thiểu 3 ký tự).").max(500, "Lý do tối đa 500 ký tự.") }),
  z.object({ active: z.literal(true) }),
], { error: "Chọn ngừng hoặc dùng lại hồ sơ." });
export type PatientStatusInput = z.infer<typeof PatientStatusSchema>;
export function parsePatientStatus(input: unknown): PatientStatusInput {
  const result = PatientStatusSchema.safeParse(input);
  if (!result.success) throw new PatientDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Trạng thái hồ sơ không hợp lệ.");
  return result.data;
}

export function normalizePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s().-]/g, "");
  if (/^\+84\d{9}$/.test(compact)) return `0${compact.slice(3)}`;
  if (/^84\d{9}$/.test(compact)) return `0${compact.slice(2)}`;
  if (/^0\d{9}$/.test(compact)) return compact;
  return compact;
}

export class PatientDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "DUPLICATE_CANDIDATES">("PatientDomainError") {
  constructor(code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "DUPLICATE_CANDIDATES", message: string, readonly candidates?: unknown[]) {
    super(code, message, candidates ? { candidates } : undefined);
  }
}

export function parsePatientInput(input: unknown): PatientInput {
  const result = PatientInputSchema.safeParse(input);
  if (!result.success) throw new PatientDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Thông tin bệnh nhân không hợp lệ.");
  return result.data;
}

export function parsePatientFilter(input: unknown): PatientFilter {
  const result = PatientFilterSchema.safeParse(input);
  if (!result.success) throw new PatientDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Bộ lọc bệnh nhân không hợp lệ.");
  return result.data;
}

export function parsePatientId(input: unknown): string {
  if (input === "") throw new PatientDomainError("VALIDATION_ERROR", "Thiếu mã hồ sơ.");
  const result = PatientIdSchema.safeParse(input);
  if (!result.success) throw new PatientDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã hồ sơ không hợp lệ.");
  return result.data;
}
