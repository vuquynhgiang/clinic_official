export class InventoryReceiptDomainError extends Error {
  constructor(public readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(message);
    this.name = "InventoryReceiptDomainError";
  }
}
