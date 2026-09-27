import { createHash } from "node:crypto";
import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export const inventoryErrorCodes = [
  "VALIDATION_ERROR",
  "INSUFFICIENT_STOCK",
  "IDEMPOTENCY_CONFLICT",
  "INACTIVE_REFERENCE",
  "INTERNAL_ERROR",
] as const;

export type InventoryErrorCode = (typeof inventoryErrorCodes)[number];

export class InventoryDomainError extends createDomainErrorClass<InventoryErrorCode>("InventoryDomainError") {}

const ledgerCommandSchema = z
  .object({
    type: z.enum(["NHAP", "XUAT", "DIEU_CHINH", "CHUYEN_VI_TRI", "HUY", "TRA_NHA_CUNG_CAP"]),
    locationId: z.string().uuid().transform((value) => value.toLowerCase()),
    medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
    lotId: z.string().uuid().transform((value) => value.toLowerCase()),
    qtyDelta: z.number().int().min(-2_147_483_647).max(2_147_483_647),
    idempotencyKey: z.string().trim().min(1).max(100),
    performedBy: z.string().trim().min(1).max(200),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .superRefine((command, context) => {
    const signIsValid = command.type === "NHAP"
      ? command.qtyDelta > 0
      : command.type === "XUAT" || command.type === "HUY" || command.type === "TRA_NHA_CUNG_CAP"
        ? command.qtyDelta < 0
        : command.qtyDelta !== 0;

    if (!signIsValid) {
      context.addIssue({
        code: "custom",
        path: ["qtyDelta"],
        message: "NHAP cần số lượng dương; XUAT/HUY/TRA_NHA_CUNG_CAP cần số lượng âm; điều chỉnh/chuyển vị trí không được bằng 0.",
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

export function parseLegacyLedgerCommand(input: unknown): LedgerCommand & { type: "NHAP" | "XUAT" } {
  const command = parseLedgerCommand(input);
  if (command.type !== "NHAP" && command.type !== "XUAT") {
    throw new InventoryDomainError("VALIDATION_ERROR", "Legacy ledger endpoint chỉ nhận biến động nhập hoặc xuất kho.");
  }
  return command as LedgerCommand & { type: "NHAP" | "XUAT" };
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
