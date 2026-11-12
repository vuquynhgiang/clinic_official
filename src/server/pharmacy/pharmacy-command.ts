import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export class PharmacyDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "INSUFFICIENT_STOCK">("PharmacyDomainError") {}

const uuid = (label: string) => z.string().uuid(`${label} không hợp lệ.`).transform((value) => value.toLowerCase());

const ItemSchema = z.object({
  prescriptionLineId: uuid("Mã dòng toa"),
  quantity: z.preprocess((value) => (typeof value === "string" && value.trim() !== "" ? Number(value) : value), z.number("Số lượng phải là số.").int("Số lượng phải là số nguyên.").positive("Số lượng phải lớn hơn 0.").max(2147483647, "Số lượng vượt quá giới hạn.")),
}).strict();

/** Các dòng bệnh nhân mua lần này; dòng không mua thì không có mặt (hoặc số lượng 0 bị loại ở giao diện). */
const ItemsSchema = z.array(ItemSchema).min(1, "Chọn ít nhất một thuốc để bán.").max(100, "Tối đa 100 dòng mỗi phiếu.").refine((items) => new Set(items.map((item) => item.prescriptionLineId)).size === items.length, "Mỗi dòng toa chỉ xuất hiện một lần.");

/** Phân bổ lô/vị trí do dược sĩ chọn thay cho đề xuất FEFO: tổng từng dòng phải đúng số lượng bán, chỉ trong các lô hợp lệ. */
const AllocationsSchema = z.array(z.object({
  prescriptionLineId: uuid("Mã dòng toa"),
  stockId: uuid("Mã tồn kho"),
  quantity: z.number("Số lượng lấy phải là số.").int("Số lượng lấy phải là số nguyên.").positive("Số lượng lấy phải lớn hơn 0.").max(2147483647, "Số lượng vượt quá giới hạn."),
}).strict()).max(500, "Quá nhiều dòng phân bổ.");

export const CreateSaleSchema = z.object({
  visitId: uuid("Mã lượt khám"),
  items: ItemsSchema,
  allocations: AllocationsSchema.optional(),
  paymentMethod: z.enum(["CASH", "TRANSFER", "CARD"], { message: "Chọn hình thức thanh toán." }),
}).strict();
export type CreateSaleInput = z.infer<typeof CreateSaleSchema>;

export const PreviewSchema = z.object({ visitId: uuid("Mã lượt khám"), items: ItemsSchema, allocations: AllocationsSchema.optional() }).strict();
export type PreviewInput = z.infer<typeof PreviewSchema>;

export const VoidSaleSchema = z.object({ reason: z.string().trim().min(3, "Nhập lý do hủy (tối thiểu 3 ký tự).").max(500, "Lý do tối đa 500 ký tự.") }).strict();

export const IdempotencyKeySchema = z.string().trim().min(1, "Thiếu khóa idempotency.").max(100, "Khóa idempotency tối đa 100 ký tự.");

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new PharmacyDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
