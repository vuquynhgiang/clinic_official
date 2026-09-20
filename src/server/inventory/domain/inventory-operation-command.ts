import { createHash } from "node:crypto";
import { z } from "zod";

const stockRefSchema = z.object({
  locationId: z.string().uuid().transform((value) => value.toLowerCase()),
  medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
  lotId: z.string().uuid().transform((value) => value.toLowerCase()),
});

const replacementSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("TRANSFER"),
    source: stockRefSchema,
    destination: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
  z.object({
    action: z.literal("DISPOSE"),
    source: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
  z.object({
    action: z.literal("SUPPLIER_RETURN"),
    source: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
]);

const operationCommandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("TRANSFER"),
    idempotencyKey: z.string().trim().min(1).max(100),
    reason: z.string().trim().min(1).max(2000),
    source: stockRefSchema,
    destination: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
  z.object({
    action: z.literal("DISPOSE"),
    idempotencyKey: z.string().trim().min(1).max(100),
    reason: z.string().trim().min(1).max(2000),
    source: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
  z.object({
    action: z.literal("SUPPLIER_RETURN"),
    idempotencyKey: z.string().trim().min(1).max(100),
    reason: z.string().trim().min(1).max(2000),
    source: stockRefSchema,
    quantity: z.number().int().min(1).max(2_147_483_647),
  }),
  z.object({
    action: z.literal("CORRECTION"),
    idempotencyKey: z.string().trim().min(1).max(100),
    reason: z.string().trim().min(1).max(2000),
    operationId: z.string().uuid().transform((value) => value.toLowerCase()),
    replacement: replacementSchema,
  }),
]).superRefine((command, context) => {
  const add = (path: (string | number)[], message: string) => context.addIssue({ code: "custom", path, message });
  if (command.action === "TRANSFER") {
    if (command.source.locationId === command.destination.locationId) add(["destination", "locationId"], "Vị trí nguồn và đích phải khác nhau.");
    if (command.source.medicineId !== command.destination.medicineId || command.source.lotId !== command.destination.lotId) add(["destination"], "Chuyển vị trí phải giữ nguyên thuốc và lô nguồn.");
  }
  if (command.action === "CORRECTION" && command.replacement.action === "TRANSFER") {
    if (command.replacement.source.locationId === command.replacement.destination.locationId) add(["replacement", "destination", "locationId"], "Vị trí nguồn và đích phải khác nhau.");
    if (command.replacement.source.medicineId !== command.replacement.destination.medicineId || command.replacement.source.lotId !== command.replacement.destination.lotId) add(["replacement", "destination"], "Chuyển vị trí phải giữ nguyên thuốc và lô nguồn.");
  }
});

export type InventoryOperationCommand = z.infer<typeof operationCommandSchema>;
export type InventoryOperationReplacement = z.infer<typeof replacementSchema>;
export type InventoryStockRef = z.infer<typeof stockRefSchema>;
export type InventoryOperationAction = InventoryOperationCommand["action"];

export class InventoryOperationDomainError extends Error {
  constructor(
    public readonly code: "VALIDATION_ERROR" | "INSUFFICIENT_STOCK" | "IDEMPOTENCY_CONFLICT" | "NOT_FOUND" | "INACTIVE_REFERENCE" | "OPERATION_CONFLICT",
    message: string,
  ) {
    super(message);
    this.name = "InventoryOperationDomainError";
  }
}

export function parseInventoryOperationCommand(input: unknown): InventoryOperationCommand {
  const result = operationCommandSchema.safeParse(input);
  if (!result.success) throw new InventoryOperationDomainError("VALIDATION_ERROR", "Dữ liệu xử lý kho không hợp lệ.");
  return result.data;
}

function canonicalReplacement(replacement: InventoryOperationReplacement) {
  return replacement.action === "TRANSFER"
    ? [replacement.action, replacement.source.locationId, replacement.source.medicineId, replacement.source.lotId, replacement.destination.locationId, replacement.quantity]
    : [replacement.action, replacement.source.locationId, replacement.source.medicineId, replacement.source.lotId, replacement.quantity];
}

export function fingerprintInventoryOperation(command: InventoryOperationCommand, performedBy: string): string {
  const payload = command.action === "TRANSFER"
    ? [command.action, command.reason, performedBy, command.source, command.destination, command.quantity]
    : command.action === "CORRECTION"
      ? [command.action, command.reason, performedBy, command.operationId, canonicalReplacement(command.replacement)]
      : [command.action, command.reason, performedBy, command.source, command.quantity];
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
