import { isRetryableTransactionError } from "./post-ledger-entry";
import { fingerprintInventoryAdjustment, parseInventoryAdjustmentCommand, type InventoryAdjustmentCommand } from "../domain/inventory-adjustment-command";

export type AdjustmentItemResult = {
  locationId: string;
  medicineId: string;
  lotId: string;
  systemQty: number;
  actualQty: number;
  delta: number;
  needsAdjustment: boolean;
};

export type AdjustmentLedgerRecord = {
  id: string;
  type: "DIEU_CHINH";
  locationId: string;
  medicineId: string;
  lotId: string;
  qtyDelta: number;
  idempotencyKey: string;
  performedBy: string;
  reason: string | null;
  performedAt: Date;
};

export type InventoryAdjustmentPreview = {
  action: "PREVIEW";
  reason: string;
  items: AdjustmentItemResult[];
};

export type InventoryAdjustmentConfirmation = {
  action: "CONFIRM";
  reason: string;
  idempotencyKey: string;
  replayed: boolean;
  items: AdjustmentItemResult[];
  ledgers: AdjustmentLedgerRecord[];
};

export interface InventoryAdjustmentRepository {
  previewAdjustment(command: InventoryAdjustmentCommand): Promise<InventoryAdjustmentPreview>;
  confirmAdjustment(command: InventoryAdjustmentCommand, performedBy: string, requestHash: string): Promise<InventoryAdjustmentConfirmation>;
}

export async function previewInventoryAdjustment(input: unknown, repository: InventoryAdjustmentRepository) {
  const command = parseInventoryAdjustmentCommand(input);
  if (command.action !== "PREVIEW") throw new Error("Unreachable preview action state.");
  return repository.previewAdjustment(command);
}

export async function confirmInventoryAdjustment(input: unknown, performedBy: string, repository: InventoryAdjustmentRepository) {
  const command = parseInventoryAdjustmentCommand(input);
  if (command.action !== "CONFIRM") throw new Error("Unreachable confirm action state.");
  const requestHash = fingerprintInventoryAdjustment(command, performedBy);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await repository.confirmAdjustment(command, performedBy, requestHash);
    } catch (error) {
      if (attempt < 3 && isRetryableTransactionError(error)) continue;
      throw error;
    }
  }
  throw new Error("Unreachable transaction retry state.");
}
