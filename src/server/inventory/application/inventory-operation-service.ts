import { isRetryableTransactionError } from "./post-ledger-entry";
import {
  fingerprintInventoryOperation,
  parseInventoryOperationCommand,
  type InventoryOperationCommand,
} from "../domain/inventory-operation-command";

export type InventoryOperationLedgerRecord = {
  id: string;
  type: "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP";
  operationId: string | null;
  locationId: string;
  medicineId: string;
  lotId: string;
  qtyDelta: number;
  idempotencyKey: string;
  performedBy: string;
  reason: string | null;
  isReversal: boolean;
  performedAt: Date;
};

export type InventoryOperationResult = {
  operation: {
    id: string;
    operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION";
    idempotencyKey: string;
    reason: string;
    performedBy: string;
    correctsOperationId: string | null;
    createdAt: Date;
  };
  ledgers: InventoryOperationLedgerRecord[];
  replayed: boolean;
};

export type InventoryOperationListItem = InventoryOperationResult["operation"] & {
  ledgerCount: number;
  performedByName: string;
};

export interface InventoryOperationRepository {
  postOperation(command: InventoryOperationCommand, performedBy: string, requestHash: string): Promise<InventoryOperationResult>;
  listOperations(): Promise<InventoryOperationListItem[]>;
}

export async function postInventoryOperation(input: unknown, performedBy: string, repository: InventoryOperationRepository) {
  const command = parseInventoryOperationCommand(input);
  const requestHash = fingerprintInventoryOperation(command, performedBy);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await repository.postOperation(command, performedBy, requestHash);
    } catch (error) {
      if (attempt < 3 && isRetryableTransactionError(error)) continue;
      throw error;
    }
  }
  throw new Error("Unreachable transaction retry state.");
}
