import { z } from "zod";

export const MedicineInputSchema = z.object({
  name: z.string().trim().min(1, "Tên thuốc là bắt buộc.").max(200),
  unitBase: z.string().trim().min(1, "Đơn vị cơ sở là bắt buộc.").max(50),
  description: z.string().trim().max(2000).nullable().optional(),
  priceVnd: z.number().int("Giá bán phải là số nguyên.").nonnegative("Giá bán không được âm."),
  reorderThreshold: z.number().int("Ngưỡng tồn phải là số nguyên.").nonnegative("Ngưỡng tồn không được âm."),
});

export const MedicineFilterSchema = z.object({
  search: z.string().trim().max(200).default(""),
  active: z.enum(["active", "inactive", "all"]).default("active"),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export type MedicineInput = z.infer<typeof MedicineInputSchema>;
export type MedicineFilter = z.infer<typeof MedicineFilterSchema>;

export class MedicineDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND", message: string) {
    super(message);
    this.name = "MedicineDomainError";
  }
}
