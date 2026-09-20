import { InventoryReceiptDomainError } from "../domain/inventory-receipt-command";

export type ReceiptFinalizeAction = "CONFIRM" | "CLOSE";
export type CloseReceiptResult = { receiptId: string; status: "CONFIRMED" | "CLOSED"; ledgerIds: string[]; replayed: boolean };
export interface InventoryReceiptRepository { closeReceipt(receiptId: string, actorId: string, action: ReceiptFinalizeAction): Promise<CloseReceiptResult>; }

export function retryableInventoryReceiptTransaction(error: unknown) { return typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034"); }

export async function finalizeInventoryReceipt(receiptId: string, actorId: string, action: ReceiptFinalizeAction, repository: InventoryReceiptRepository) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receiptId)) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Mã phiếu nhập kho không hợp lệ.");
  if (!actorId) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Thiếu người thực hiện.");
  if (action !== "CONFIRM" && action !== "CLOSE") throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Thao tác phiếu nhập kho không hợp lệ.");
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try { return await repository.closeReceipt(receiptId, actorId, action); } catch (error) { if (attempt < 3 && retryableInventoryReceiptTransaction(error)) continue; throw error; }
  }
  throw new Error("Unreachable receipt close retry state.");
}
