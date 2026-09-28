import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { InventoryAdjustmentConfirmation, InventoryAdjustmentPreview, InventoryAdjustmentRepository, AdjustmentItemResult, AdjustmentLedgerRecord } from "../application/inventory-adjustment-service";
import { InventoryAdjustmentDomainError, type InventoryAdjustmentCommand, type InventoryAdjustmentItem } from "../domain/inventory-adjustment-command";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";

type Transaction = Prisma.TransactionClient;
type StockRow = { locationId: string; medicineId: string; lotId: string; qtyOnHand: number };

function itemKey(item: Pick<InventoryAdjustmentItem, "locationId" | "medicineId" | "lotId">) {
  return `${item.locationId}:${item.medicineId}:${item.lotId}`;
}

function toResults(command: InventoryAdjustmentCommand, stockByKey: Map<string, StockRow>): AdjustmentItemResult[] {
  return command.items.map((item) => {
    const stock = stockByKey.get(itemKey(item));
    if (!stock) throw new InventoryAdjustmentDomainError(command.action === "CONFIRM" ? "STALE_STOCK" : "NOT_FOUND", command.action === "CONFIRM" ? "Số dư đã thay đổi sau preview. Vui lòng tải lại và preview lại kiểm kê." : "Một hoặc nhiều dòng tồn kho không còn tồn tại.");
    return { locationId: item.locationId, medicineId: item.medicineId, lotId: item.lotId, systemQty: stock.qtyOnHand, actualQty: item.actualQty, delta: item.actualQty - stock.qtyOnHand, needsAdjustment: item.actualQty !== stock.qtyOnHand };
  });
}

async function loadStock(transaction: Transaction, command: InventoryAdjustmentCommand): Promise<Map<string, StockRow>> {
  const rows = await transaction.stockByLocation.findMany({
    where: { OR: command.items.map((item) => ({ locationId: item.locationId, medicineId: item.medicineId, lotId: item.lotId })) },
    select: { locationId: true, medicineId: true, lotId: true, qtyOnHand: true },
  });
  return new Map(rows.map((row) => [itemKey(row), row]));
}

function validateExpected(command: InventoryAdjustmentCommand, results: AdjustmentItemResult[]) {
  for (const [index, item] of command.items.entries()) {
    if (item.expectedQtyOnHand !== results[index].systemQty) {
      throw new InventoryAdjustmentDomainError("STALE_STOCK", "Số dư đã thay đổi sau preview. Vui lòng tải lại và preview lại kiểm kê.");
    }
  }
}

export class PrismaInventoryAdjustmentRepository implements InventoryAdjustmentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async previewAdjustment(command: InventoryAdjustmentCommand): Promise<InventoryAdjustmentPreview> {
    return this.prisma.$transaction(async (transaction) => {
      const stock = await loadStock(transaction, command);
      return { action: "PREVIEW", reason: command.reason, items: toResults(command, stock) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async confirmAdjustment(command: InventoryAdjustmentCommand, performedBy: string, requestHash: string): Promise<InventoryAdjustmentConfirmation> {
    return this.prisma.$transaction(async (transaction) => confirmInTransaction(transaction, command, performedBy, requestHash), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

async function confirmInTransaction(transaction: Transaction, command: InventoryAdjustmentCommand, performedBy: string, requestHash: string): Promise<InventoryAdjustmentConfirmation> {
  const existing = await transaction.inventoryAdjustmentRequest.findUnique({ where: { idempotencyKey: command.idempotencyKey }, include: { ledgerEntries: { orderBy: { id: "asc" } } } });
  if (existing) {
    if (existing.requestHash !== requestHash) throw new InventoryAdjustmentDomainError("IDEMPOTENCY_CONFLICT", "Idempotency key đã được dùng cho một yêu cầu kiểm kê khác.");
    const items = existing.result && typeof existing.result === "object" && "items" in existing.result && Array.isArray(existing.result.items)
      ? existing.result.items as AdjustmentItemResult[]
      : toResults(command, await loadStock(transaction, command));
    return { action: "CONFIRM", reason: existing.reason, idempotencyKey: existing.idempotencyKey, replayed: true, items, ledgers: existing.ledgerEntries as AdjustmentLedgerRecord[] };
  }

  const stock = await loadStock(transaction, command);
  const items = toResults(command, stock);
  validateExpected(command, items);
  const adjustment = await transaction.inventoryAdjustmentRequest.create({ data: { idempotencyKey: command.idempotencyKey, requestHash, reason: command.reason, performedBy } });
  const ledgers: AdjustmentLedgerRecord[] = [];

  for (const [index, item] of command.items.entries()) {
    const delta = items[index].delta;
    if (delta === 0) continue;
    let ledger;
    try {
      const result = await postLedgerEntryInTransaction(transaction, { type: "DIEU_CHINH", locationId: item.locationId, medicineId: item.medicineId, lotId: item.lotId, qtyDelta: delta, idempotencyKey: `${adjustment.id}:${index}`, performedBy, reason: command.reason }, requestHash, { adjustmentId: adjustment.id });
      ledger = result.ledger;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "INSUFFICIENT_STOCK") throw new InventoryAdjustmentDomainError("STALE_STOCK", "Số dư đã thay đổi trong lúc xác nhận. Vui lòng preview lại kiểm kê.");
      if (error instanceof Error && "code" in error && error.code === "INACTIVE_REFERENCE") throw new InventoryAdjustmentDomainError("INACTIVE_REFERENCE", "Chỉ được chọn thuốc và vị trí đang hoạt động.");
      throw error;
    }
    ledgers.push(ledger as AdjustmentLedgerRecord);
  }

  await transaction.inventoryAdjustmentRequest.update({ where: { id: adjustment.id }, data: { result: { items } } });
  await transaction.auditEvent.create({ data: { actorId: performedBy, action: "INVENTORY_ADJUSTMENT_CONFIRMED", objectType: "InventoryAdjustmentRequest", objectId: adjustment.id, metadata: { reason: command.reason, lineCount: ledgers.length, ledgerIds: ledgers.map((ledger) => ledger.id) } } });

  return { action: "CONFIRM", reason: command.reason, idempotencyKey: command.idempotencyKey, replayed: false, items, ledgers };
}
