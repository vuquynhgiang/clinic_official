import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const visitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.").transform((value) => value.toLowerCase());

export class FefoPreviewDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("FefoPreviewDomainError") {}

export function parseFefoPreviewVisitId(input: unknown) {
  const result = visitIdSchema.safeParse(input);
  if (!result.success) throw new FefoPreviewDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}
