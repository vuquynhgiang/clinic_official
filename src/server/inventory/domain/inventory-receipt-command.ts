import { createDomainErrorClass } from "@/server/shared/domain-error";

export class InventoryReceiptDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("InventoryReceiptDomainError") {}
