import { createHash } from "node:crypto";
import { z } from "zod";

export const inventoryErrorCodes = [
  "VALIDATION_ERROR",
  "INSUFFICIENT_STOCK",
  "IDEMPOTENCY_CONFLICT",
  "INTERNAL_ERROR",
] as const;

export type InventoryErrorCode = (typeof inventoryErrorCodes)[number];

export class InventoryDomainError extends Error {
  constructor(
    public readonly code: InventoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "InventoryDomainError";
  }
}

const ledgerCommandSchema = z
  .object({
    type: z.enum(["NHAP", "XUAT"]),
    locationId: z.string().uuid().transform((value) => value.toLowerCase()),
    medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
    lotId: z.string().uuid().transform((value) => value.toLowerCase()),
    qtyDelta: z.number().int().min(-2_147_483_647).max(2_147_483_647),
    idempotencyKey: z.string().trim().min(1).max(100),
    performedBy: z.string().trim().min(1).max(200),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .superRefine((command, context) => {
    const signIsValid =
      (command.type === "NHAP" && command.qtyDelta > 0) ||
      (command.type === "XUAT" && command.qtyDelta < 0);

    if (!signIsValid) {
      context.addIssue({
        code: "custom",
        path: ["qtyDelta"],
        message: "NHAP cần số lượng dương và XUAT cần số lượng âm.",
      });
    }
  });

export type LedgerCommand = z.infer<typeof ledgerCommandSchema>;

export function parseLedgerCommand(input: unknown): LedgerCommand {
  const result = ledgerCommandSchema.safeParse(input);

  if (!result.success) {
    throw new InventoryDomainError(
      "VALIDATION_ERROR",
      "Dữ liệu biến động tồn kho không hợp lệ.",
    );
  }

  return result.data;
}

export function fingerprintLedgerCommand(command: LedgerCommand): string {
  const canonicalPayload = JSON.stringify([
    command.type,
    command.locationId,
    command.medicineId,
    command.lotId,
    command.qtyDelta,
    command.performedBy,
    command.reason ?? null,
  ]);

  return createHash("sha256").update(canonicalPayload).digest("hex");
}
