import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type {
  InventoryOperationLedgerRecord,
  InventoryOperationListItem,
  InventoryOperationRepository,
  InventoryOperationResult,
} from "../application/inventory-operation-service";
import {
  InventoryOperationDomainError,
  type InventoryOperationCommand,
  type InventoryOperationReplacement,
  type InventoryStockRef,
} from "../domain/inventory-operation-command";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";

type Transaction = Prisma.TransactionClient;
type MovementType = "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP";
type OriginalOperation = {
  id: string;
  operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN";
  ledgerEntries: Array<Parameters<typeof toLedgerRecord>[0]>;
};

function refKey(ref: InventoryStockRef) {
  return `${ref.locationId}:${ref.medicineId}:${ref.lotId}`;
}

function operationType(command: InventoryOperationCommand): "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION" {
  return command.action;
}

function replacementRefs(replacement: InventoryOperationReplacement): InventoryStockRef[] {
  return replacement.action === "TRANSFER" ? [replacement.source, replacement.destination] : [replacement.source];
}

function commandRefs(command: InventoryOperationCommand): InventoryStockRef[] {
  if (command.action === "TRANSFER") return [command.source, command.destination];
  if (command.action === "CORRECTION") return replacementRefs(command.replacement);
  return [command.source];
}

function movementTypeFor(action: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN"): MovementType {
  if (action === "TRANSFER") return "CHUYEN_VI_TRI";
  if (action === "DISPOSE") return "HUY";
  return "TRA_NHA_CUNG_CAP";
}

function operationSummary(operation: {
  id: string;
  operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION";
  idempotencyKey: string;
  reason: string;
  performedBy: string;
  correctsOperationId: string | null;
  createdAt: Date;
}) {
  return {
    id: operation.id,
    operationType: operation.operationType,
    idempotencyKey: operation.idempotencyKey,
    reason: operation.reason,
    performedBy: operation.performedBy,
    correctsOperationId: operation.correctsOperationId,
    createdAt: operation.createdAt,
  } as const;
}

function toLedgerRecord(ledger: {
  id: string;
  type: string;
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
}): InventoryOperationLedgerRecord {
  return {
    id: ledger.id,
    type: ledger.type as MovementType,
    operationId: ledger.operationId,
    locationId: ledger.locationId,
    medicineId: ledger.medicineId,
    lotId: ledger.lotId,
    qtyDelta: ledger.qtyDelta,
    idempotencyKey: ledger.idempotencyKey,
    performedBy: ledger.performedBy,
    reason: ledger.reason,
    isReversal: ledger.isReversal,
    performedAt: ledger.performedAt,
  };
}

async function validateReferences(transaction: Transaction, refs: InventoryStockRef[]) {
  const uniqueRefs = [...new Map(refs.map((ref) => [refKey(ref), ref])).values()];
  const locationIds = [...new Set(uniqueRefs.map((ref) => ref.locationId))];
  const medicineIds = [...new Set(uniqueRefs.map((ref) => ref.medicineId))];
  const lotIds = [...new Set(uniqueRefs.map((ref) => ref.lotId))];
  const [locations, medicines, lots] = await Promise.all([
    transaction.location.findMany({ where: { id: { in: locationIds } }, select: { id: true, active: true } }),
    transaction.medicine.findMany({ where: { id: { in: medicineIds } }, select: { id: true, active: true } }),
    transaction.lot.findMany({ where: { id: { in: lotIds } }, select: { id: true, medicineId: true } }),
  ]);
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  for (const ref of uniqueRefs) {
    const location = locationById.get(ref.locationId);
    const medicine = medicineById.get(ref.medicineId);
    const lot = lotById.get(ref.lotId);
    if (!location || !medicine || !lot || lot.medicineId !== ref.medicineId) throw new InventoryOperationDomainError("NOT_FOUND", "Thuốc, lô hoặc vị trí không tồn tại.");
    if (!location.active || !medicine.active) throw new InventoryOperationDomainError("INACTIVE_REFERENCE", "Chỉ được chọn thuốc và vị trí đang hoạt động.");
  }
}

async function increaseDestinationStock(transaction: Transaction, ref: InventoryStockRef) {
  await transaction.$executeRaw(Prisma.sql`
    INSERT INTO "stock_by_location" ("id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at")
    VALUES (gen_random_uuid(), ${ref.locationId}::uuid, ${ref.medicineId}::uuid, ${ref.lotId}::uuid, 0, CURRENT_TIMESTAMP)
    ON CONFLICT ("location_id", "medicine_id", "lot_id") DO NOTHING
  `);
}

// Chỉ dùng cho reversal khi correction (và hủy phiếu chuyển/xuất đã xác nhận, D59): cố ý KHÔNG check active như
// postLedgerEntryInTransaction, vì sửa sai một operation cũ không nên bị chặn bởi việc vị trí/thuốc đã ngừng dùng sau đó.
export async function applyReversalLedger(
  transaction: Transaction,
  operationId: string,
  idempotencyKey: string,
  requestHash: string,
  performedBy: string,
  reason: string,
  type: MovementType,
  ref: InventoryStockRef,
  qtyDelta: number,
) {
  if (qtyDelta > 0) await increaseDestinationStock(transaction, ref);
  const updated = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    UPDATE "stock_by_location"
    SET "qty_on_hand" = "qty_on_hand" + ${qtyDelta}, "updated_at" = CURRENT_TIMESTAMP
    WHERE "location_id" = ${ref.locationId}::uuid
      AND "medicine_id" = ${ref.medicineId}::uuid
      AND "lot_id" = ${ref.lotId}::uuid
      AND "qty_on_hand" + ${qtyDelta} >= 0
    RETURNING "id"
  `);
  if (updated.length === 0) throw new InventoryOperationDomainError("INSUFFICIENT_STOCK", "Không đủ tồn kho tại vị trí nguồn để thực hiện giao dịch.");
  return transaction.inventoryLedger.create({
    data: {
      type,
      locationId: ref.locationId,
      medicineId: ref.medicineId,
      lotId: ref.lotId,
      qtyDelta,
      idempotencyKey,
      requestHash,
      performedBy,
      reason,
      operationId,
      isReversal: true,
    },
  });
}

// Nghiệp vụ thay thế/mới (TRANSFER/DISPOSE/SUPPLIER_RETURN, kể cả phần replacement của CORRECTION)
// đi qua hàm lõi dùng chung để có cùng guard active/insufficient-stock/idempotency như mọi luồng ghi ledger khác.
async function applyReplacementLine(transaction: Transaction, operationId: string, requestHash: string, performedBy: string, reason: string, type: MovementType, ref: InventoryStockRef, qtyDelta: number, idempotencyKey: string) {
  try {
    const result = await postLedgerEntryInTransaction(transaction, { type, locationId: ref.locationId, medicineId: ref.medicineId, lotId: ref.lotId, qtyDelta, idempotencyKey, performedBy, reason }, requestHash, { operationId });
    return result.ledger;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "INSUFFICIENT_STOCK") throw new InventoryOperationDomainError("INSUFFICIENT_STOCK", "Không đủ tồn kho tại vị trí nguồn để thực hiện giao dịch.");
    if (error instanceof Error && "code" in error && error.code === "INACTIVE_REFERENCE") throw new InventoryOperationDomainError("INACTIVE_REFERENCE", "Chỉ được chọn thuốc và vị trí đang hoạt động.");
    throw error;
  }
}

async function applyReplacement(transaction: Transaction, operationId: string, requestHash: string, command: Extract<InventoryOperationCommand, { action: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" }>, performedBy: string, reason: string, keyPrefix: string) {
  const type = movementTypeFor(command.action);
  if (command.action === "TRANSFER") {
    const sourceLedger = await applyReplacementLine(transaction, operationId, requestHash, performedBy, reason, type, command.source, -command.quantity, `${keyPrefix}:source`);
    const destinationLedger = await applyReplacementLine(transaction, operationId, requestHash, performedBy, reason, type, command.destination, command.quantity, `${keyPrefix}:destination`);
    return [sourceLedger, destinationLedger];
  }
  const ledger = await applyReplacementLine(transaction, operationId, requestHash, performedBy, reason, type, command.source, -command.quantity, `${keyPrefix}:source`);
  return [ledger];
}

function replayResult(existing: {
  id: string;
  operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION";
  idempotencyKey: string;
  requestHash: string;
  reason: string;
  performedBy: string;
  correctsOperationId: string | null;
  createdAt: Date;
  ledgerEntries: Array<Parameters<typeof toLedgerRecord>[0]>;
}, requestHash: string): InventoryOperationResult {
  if (existing.requestHash !== requestHash) throw new InventoryOperationDomainError("IDEMPOTENCY_CONFLICT", "Idempotency key đã được dùng cho một yêu cầu xử lý kho khác.");
  return { operation: operationSummary(existing), ledgers: existing.ledgerEntries.map(toLedgerRecord), replayed: true };
}

export class PrismaInventoryOperationRepository implements InventoryOperationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async postOperation(command: InventoryOperationCommand, performedBy: string, requestHash: string): Promise<InventoryOperationResult> {
    return this.prisma.$transaction(async (transaction) => postOperationInTransaction(transaction, command, performedBy, requestHash), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listOperations(): Promise<InventoryOperationListItem[]> {
    const operations = await this.prisma.inventoryOperationRequest.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { _count: { select: { ledgerEntries: true } } } });
    const actorIds = [...new Set(operations.map((operation) => operation.performedBy).filter((value) => UUID_PATTERN.test(value)))];
    const actors = actorIds.length ? await this.prisma.doctorAccount.findMany({ where: { id: { in: actorIds } }, select: { id: true, displayName: true } }) : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.displayName]));
    return operations.map((operation) => ({ ...operationSummary(operation), ledgerCount: operation._count.ledgerEntries, performedByName: actorNames.get(operation.performedBy) ?? operation.performedBy }));
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function postOperationInTransaction(transaction: Transaction, command: InventoryOperationCommand, performedBy: string, requestHash: string): Promise<InventoryOperationResult> {
  const existing = await transaction.inventoryOperationRequest.findUnique({ where: { idempotencyKey: command.idempotencyKey }, include: { ledgerEntries: { orderBy: [{ performedAt: "asc" }, { id: "asc" }] } } });
  if (existing) return replayResult(existing, requestHash);

  const refs = commandRefs(command);
  await validateReferences(transaction, refs);
  let target: OriginalOperation | null = null;
  if (command.action === "CORRECTION") {
    const found = await transaction.inventoryOperationRequest.findUnique({ where: { id: command.operationId }, include: { ledgerEntries: { orderBy: [{ performedAt: "asc" }, { id: "asc" }] } } });
    target = found && found.operationType !== "CORRECTION" ? {
      id: found.id,
      operationType: found.operationType as OriginalOperation["operationType"],
      ledgerEntries: found.ledgerEntries,
    } : null;
    if (!target) throw new InventoryOperationDomainError("NOT_FOUND", "Không tìm thấy operation 2.7 cần sửa sai.");
    const existingCorrection = await transaction.inventoryOperationRequest.findFirst({ where: { correctsOperationId: target.id }, select: { id: true } });
    if (existingCorrection) throw new InventoryOperationDomainError("OPERATION_CONFLICT", "Operation này đã được sửa sai trước đó.");
  }

  const operation = await transaction.inventoryOperationRequest.create({ data: { operationType: operationType(command), idempotencyKey: command.idempotencyKey, requestHash, reason: command.reason, performedBy, correctsOperationId: target?.id ?? null } });
  const ledgers = [] as Array<Parameters<typeof toLedgerRecord>[0]>;
  if (target) {
    for (const [index, original] of target.ledgerEntries.entries()) {
      const reversed = await applyReversalLedger(transaction, operation.id, `${operation.id}:reverse:${index}`, requestHash, performedBy, command.reason, original.type as MovementType, { locationId: original.locationId, medicineId: original.medicineId, lotId: original.lotId }, -original.qtyDelta);
      ledgers.push(reversed);
    }
  }
  if (command.action === "CORRECTION") {
    const replacement = command.replacement;
    const replacementCommand = { ...replacement, idempotencyKey: command.idempotencyKey, reason: command.reason } as Extract<InventoryOperationCommand, { action: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" }>;
    ledgers.push(...await applyReplacement(transaction, operation.id, requestHash, replacementCommand, performedBy, command.reason, `${operation.id}:replacement`));
  } else {
    const replacementCommand = command as Extract<InventoryOperationCommand, { action: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" }>;
    ledgers.push(...await applyReplacement(transaction, operation.id, requestHash, replacementCommand, performedBy, command.reason, operation.id));
  }

  const records = ledgers.map(toLedgerRecord);
  const result = { operation: operationSummary(operation), ledgers: records, replayed: false } satisfies InventoryOperationResult;
  await transaction.inventoryOperationRequest.update({ where: { id: operation.id }, data: { result: { ledgerIds: records.map((ledger) => ledger.id), correctionOfId: target?.id ?? null } } });
  await transaction.auditEvent.create({ data: { actorId: performedBy, action: command.action === "CORRECTION" ? "INVENTORY_OPERATION_CORRECTED" : `INVENTORY_${command.action}_CONFIRMED`, objectType: "InventoryOperationRequest", objectId: operation.id, metadata: { operationType: operation.operationType, reason: command.reason, lineCount: records.length, correctsOperationId: target?.id ?? null } } });
  return result;
}
