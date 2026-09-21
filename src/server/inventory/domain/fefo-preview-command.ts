import { z } from "zod";

const visitIdSchema = z.string().uuid("Mã lượt khám không hợp lệ.").transform((value) => value.toLowerCase());

export class FefoPreviewDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(message);
    this.name = "FefoPreviewDomainError";
  }
}

export function parseFefoPreviewVisitId(input: unknown) {
  const result = visitIdSchema.safeParse(input);
  if (!result.success) throw new FefoPreviewDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}
