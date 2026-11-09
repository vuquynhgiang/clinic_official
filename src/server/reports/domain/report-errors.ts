import { createDomainErrorClass } from "@/server/shared/domain-error";

export class ReportDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "FORBIDDEN" | "NOT_FOUND" | "IDEMPOTENCY_CONFLICT">("ReportDomainError") {}
