import { InventoryReceiptDomainError } from "../domain/inventory-receipt-command";
import type { InventoryReceiptInput } from "./inventory-receipt-input";
import { withTransactionRetry } from "./post-ledger-entry";

export interface UpdateInventoryReceiptRepository {
  updateDraftReceipt(receiptId: string, actorId: string, input: InventoryReceiptInput): Promise<unknown>;
}

export async function updateInventoryReceipt(receiptId: string, actorId: string, input: InventoryReceiptInput, repository: UpdateInventoryReceiptRepository) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receiptId) || !actorId) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Thiếu mã phiếu hợp lệ hoặc người thực hiện.");
  return withTransactionRetry(() => repository.updateDraftReceipt(receiptId, actorId, input));
}
