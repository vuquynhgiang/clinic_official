import { createHash } from "node:crypto";
import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

const adjustmentItemSchema = z.object({
  locationId: z.string().uuid().transform((value) => value.toLowerCase()),
  medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
  lotId: z.string().uuid().transform((value) => value.toLowerCase()),
  actualQty: z.number().int().min(0).max(2_147_483_647),
  expectedQtyOnHand: z.number().int().min(0).max(2_147_483_647).optional(),
});

const adjustmentCommandSchema = z.object({
  action: z.enum(["PREVIEW", "CONFIRM"]),
  idempotencyKey: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1).max(2000),
  items: z.array(adjustmentItemSchema).min(1).max(500),
}).superRefine((command, context) => {
  const keys = new Set<string>();
  for (const [index, item] of command.items.entries()) {
    const key = `${item.locationId}:${item.medicineId}:${item.lotId}`;
    if (keys.has(key)) {
      context.addIssue({ code: "custom", path: ["items", index], message: "Không được chọn trùng dòng tồn kho." });
    }
    keys.add(key);
    if (command.action === "CONFIRM" && item.expectedQtyOnHand === undefined) {
      context.addIssue({ code: "custom", path: ["items", index, "expectedQtyOnHand"], message: "Thiếu số dư hệ thống tại thời điểm preview." });
    }
  }
});

export type InventoryAdjustmentCommand = z.infer<typeof adjustmentCommandSchema>;
export type InventoryAdjustmentItem = InventoryAdjustmentCommand["items"][number];

export class InventoryAdjustmentDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "INSUFFICIENT_STOCK" | "IDEMPOTENCY_CONFLICT" | "STALE_STOCK" | "NOT_FOUND" | "INACTIVE_REFERENCE">("InventoryAdjustmentDomainError") {}

export function parseInventoryAdjustmentCommand(input: unknown): InventoryAdjustmentCommand {
  const result = adjustmentCommandSchema.safeParse(input);
  if (!result.success) throw new InventoryAdjustmentDomainError("VALIDATION_ERROR", "Dữ liệu kiểm kê và điều chỉnh tồn kho không hợp lệ.");
  return result.data;
}

export function fingerprintInventoryAdjustment(command: InventoryAdjustmentCommand, performedBy: string): string {
  const canonicalItems = [...command.items]
    .sort((left, right) => `${left.locationId}:${left.medicineId}:${left.lotId}`.localeCompare(`${right.locationId}:${right.medicineId}:${right.lotId}`))
    .map((item) => [item.locationId, item.medicineId, item.lotId, item.actualQty, item.expectedQtyOnHand ?? null]);
  return createHash("sha256").update(JSON.stringify([command.reason, performedBy, canonicalItems])).digest("hex");
}
