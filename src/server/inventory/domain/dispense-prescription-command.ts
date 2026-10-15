import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const visitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.").transform((value) => value.toLowerCase());
const idempotencyKeySchema = z.string().trim().min(1, "Thiếu khóa idempotency.").max(100, "Khóa idempotency tối đa 100 ký tự.");

const manualAllocationSchema = z.object({
  lineId: z.string().uuid("Mã dòng toa không hợp lệ.").transform((value) => value.toLowerCase()),
  stockId: z.string().uuid("Mã tồn kho không hợp lệ.").transform((value) => value.toLowerCase()),
  quantityBase: z.number().int("Số lượng phải là số nguyên.").positive("Số lượng phải lớn hơn 0."),
});
const manualAllocationsSchema = z.array(manualAllocationSchema).min(1, "Danh sách phân bổ trống.");

export type ManualAllocationInput = z.infer<typeof manualAllocationSchema>;

export class DispensePrescriptionDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "INSUFFICIENT_STOCK">("DispensePrescriptionDomainError") {}

export function parseDispenseVisitId(input: unknown) {
  const result = visitIdSchema.safeParse(input);
  if (!result.success) throw new DispensePrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}

export function parseDispenseIdempotencyKey(input: unknown) {
  const result = idempotencyKeySchema.safeParse(input);
  if (!result.success) throw new DispensePrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Khóa idempotency không hợp lệ.");
  return result.data;
}

const cancelReasonSchema = z.string().trim().min(1, "Cần nhập lý do hủy phiếu.").max(500, "Lý do hủy tối đa 500 ký tự.");

export function parseCancelReason(input: unknown) {
  const result = cancelReasonSchema.safeParse(input);
  if (!result.success) throw new DispensePrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Lý do hủy không hợp lệ.");
  return result.data;
}

export function parseManualAllocations(input: unknown): ManualAllocationInput[] | null {
  // Không có dòng nào cần chọn lô (toa rỗng hoặc chỉ có dòng mua ngoài) thì cũng không có phân bổ thủ công.
  if (input === undefined || input === null || (Array.isArray(input) && input.length === 0)) return null;
  const result = manualAllocationsSchema.safeParse(input);
  if (!result.success) throw new DispensePrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Danh sách phân bổ lô không hợp lệ.");
  return result.data;
}
