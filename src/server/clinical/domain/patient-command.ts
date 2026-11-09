import { z } from "zod";
import { clinicToday, dateToDateOnly } from "@/shared/clinic-date";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { csvList } from "@/shared/query-list";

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
