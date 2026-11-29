import { STORAGE_CONDITIONS } from "@/shared/storage-rules";
import { z } from "zod";
import { MEDICINE_BASE_UNIT_LABELS } from "@/shared/medicine-units";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { isValidRegistrationNumber, normalizeRegistrationNumber, PRESCRIPTION_GROUPS } from "@/shared/medicine-national";

// Dữ liệu đơn thuốc quốc gia: thiếu key khi sửa nghĩa là giữ nguyên (client cũ), chuỗi trống hoặc null là xóa.
const blankToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);
const nationalText = (label: string, max: number) => z.preprocess(blankToNull, z.string().trim().max(max, `${label} tối đa ${max} ký tự.`).nullable().optional());

export const MedicineBaseUnitSchema = z.enum(MEDICINE_BASE_UNIT_LABELS);
export const MedicineTypeSchema = z.enum(["Thuốc uống", "Thuốc tiêm", "Dụng cụ y tế"]);
/** purchasePrice là giá mua theo đơn vị bán (vd theo Hộp); kết quả trả về là giá bán theo Cái (đơn vị cơ sở). */
export function calculateDefaultSalePrice(purchasePrice: number, conversionUnit: number) { return Math.round((purchasePrice / conversionUnit) * 1.2); }
export const MedicineSpecificationInputSchema = z.object({
  barcode: z.preprocess((value) => typeof value === "string" && value.trim() === "" ? null : value, z.string().trim().max(100, "Barcode tối đa 100 ký tự.").nullable().optional()),
  unitBase: MedicineBaseUnitSchema,
  conversionUnit: z.number().int("Đơn vị quy đổi phải là số nguyên.").min(1, "Đơn vị quy đổi tối thiểu là 1."),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
}).superRefine((value, context) => {
  if (value.unitBase === "Cái" && value.conversionUnit !== 1) context.addIssue({ code: z.ZodIssueCode.custom, path: ["conversionUnit"], message: "Đơn vị cơ sở Cái phải có đơn vị quy đổi bằng 1." });
  if (value.effectiveTo && value.effectiveTo <= value.effectiveFrom) context.addIssue({ code: z.ZodIssueCode.custom, path: ["effectiveTo"], message: "Thời điểm kết thúc phải sau thời điểm bắt đầu." });
});

/** Mã thuốc nội bộ: chữ in hoa, số, dấu chấm, gạch; tối đa 20 ký tự. Bỏ trống thì database tự cấp T00001, T00002... */
export const MEDICINE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;
export const MedicineInputSchema = z.object({
  /** Chỉ dùng khi TẠO (vd nhập Excel giữ mã cũ từ AppSheet); mã đã cấp không sửa được (sửa thuốc bỏ qua trường này). */
  code: z.preprocess(
    (value) => (typeof value === "string" ? (value.trim() === "" ? undefined : value.trim().toUpperCase()) : value ?? undefined),
    z.string().regex(MEDICINE_CODE_PATTERN, "Mã thuốc chỉ gồm chữ, số, dấu chấm hoặc gạch, tối đa 20 ký tự.").optional(),
  ),
  barcode: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? null : value,
    z.string().trim().max(100, "Barcode tối đa 100 ký tự.").nullable().optional(),
  ),
  name: z.string().trim().min(1, "Tên thuốc là bắt buộc.").max(200),
  medicineType: MedicineTypeSchema.default("Thuốc uống"),
  unitBase: MedicineBaseUnitSchema,
  description: z.string().trim().max(2000).nullable().optional(),
  price: z.number().int("Giá bán phải là số nguyên.").nonnegative("Giá bán không được âm.").max(2147483647, "Giá bán vượt giới hạn."),
  purchasePrice: z.number().int("Giá mua phải là số nguyên.").nonnegative("Giá mua không được âm.").max(2147483647, "Giá mua vượt giới hạn."),
  conversionUnit: z.number().int("Đơn vị quy đổi phải là số nguyên.").min(1, "Đơn vị quy đổi tối thiểu là 1.").max(2147483647, "Đơn vị quy đổi vượt giới hạn."),
  reorderThreshold: z.number().int("Ngưỡng tồn phải là số nguyên.").nonnegative("Ngưỡng tồn không được âm.").max(2147483647, "Ngưỡng tồn vượt giới hạn."),
  /** Liên kết tới danh mục thuốc dùng chung; vắng mặt = giữ liên kết cũ, null = gỡ liên kết. */
  nationalDrugId: z.string().uuid("Thuốc trong danh mục quốc gia không hợp lệ.").nullable().optional(),
  registrationNumber: z.preprocess((value) => (typeof value === "string" ? (value.trim() === "" ? null : normalizeRegistrationNumber(value)) : value), z.string().refine(isValidRegistrationNumber, "Số đăng ký gồm 3 đến 20 ký tự chữ, số hoặc dấu gạch (ví dụ VD-12345-19).").nullable().optional()),
  activeIngredient: nationalText("Hoạt chất", 500),
  strength: nationalText("Hàm lượng", 100),
  dosageForm: nationalText("Dạng bào chế", 100),
  prescriptionGroup: z.enum(PRESCRIPTION_GROUPS, { message: "Nhóm kê đơn không hợp lệ." }).optional(),
  prescribingUnit: nationalText("Đơn vị kê đơn", 50),
  administrationRoute: nationalText("Đường dùng", 100),
  storageCondition: z.enum(STORAGE_CONDITIONS, { message: "Điều kiện bảo quản không hợp lệ." }).optional(),
}).superRefine((value, context) => {
  if (value.unitBase === "Cái" && value.conversionUnit !== 1) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["conversionUnit"], message: "Đơn vị cơ sở Cái phải có đơn vị quy đổi bằng 1." });
  }
  if (value.price < value.purchasePrice / value.conversionUnit) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["price"], message: "Giá bán không được thấp hơn giá mua." });
  }
});

export const MedicineFilterSchema = z.object({
  search: z.string().trim().max(200).default(""),
  active: z.enum(["active", "inactive", "all"]).default("active"),
  /** "1": chỉ thuốc còn thiếu dữ liệu đơn thuốc quốc gia (số đăng ký, hoạt chất, đơn vị kê đơn; không tính dụng cụ y tế). */
  nationalGaps: z.enum(["1"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export type MedicineInput = z.infer<typeof MedicineInputSchema>;
export type MedicineSpecificationInput = z.infer<typeof MedicineSpecificationInputSchema>;
export type MedicineFilter = z.infer<typeof MedicineFilterSchema>;

export class MedicineDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("MedicineDomainError") {}
