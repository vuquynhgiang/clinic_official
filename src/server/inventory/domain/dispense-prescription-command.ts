import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const visitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.").transform((value) => value.toLowerCase());
const idempotencyKeySchema = z.string().trim().min(1, "Thiếu khóa idempotency.").max(100, "Khóa idempotency tối đa 100 ký tự.");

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
