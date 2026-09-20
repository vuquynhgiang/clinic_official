import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";
import { dateValue, fingerprintInventoryDocument, type DocumentKind, type InventoryCountInput, type InventoryDispatchInput, type InventoryDocumentInput, type InventoryTransferInput } from "../domain/inventory-document-command";
import { InventoryDocumentDomainError } from "../domain/inventory-document-command";

type Transaction = Prisma.TransactionClient;
type DocumentDatabase = PrismaClient | Transaction;
type Ref = { locationId: string; medicineId: string; lotId: string };
type CountLineInput = InventoryCountInput["lines"][number];
type TransferLineInput = InventoryTransferInput["lines"][number];
type DispatchLineInput = InventoryDispatchInput["lines"][number];

const countInclude = { lines: { include: { medicine: { select: { id: true, name: true, unitBase: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true } }, location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } } } } } as const;
const transferInclude = { lines: { include: { medicine: { select: { id: true, name: true, unitBase: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true } }, sourceLocation: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } }, destinationLocation: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } } } } } as const;
const dispatchInclude = { lines: { include: { medicine: { select: { id: true, name: true, unitBase: true } }, lot: { select: { id: true, lotNumber: true, expiredDate: true } }, location: { select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } } } } } as const;

function codePrefix(kind: DocumentKind, date: Date) {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear()).slice(-2);
  return `${kind === "COUNT" ? "KK" : kind === "TRANSFER" ? "CK" : "XK"}${day}${month}${year}-`;
}

function keyOf(ref: Ref) { return `${ref.locationId}:${ref.medicineId}:${ref.lotId}`; }
function uniqueRefs(refs: Ref[]) { return [...new Map(refs.map((ref) => [keyOf(ref), ref])).values()]; }

function confirmationHash(kind: DocumentKind, documentId: string, idempotencyKey: string, actorId: string) {
  return createHash("sha256").update(JSON.stringify([kind, documentId, idempotencyKey, actorId])).digest("hex");
}

async function nextCode(transaction: DocumentDatabase, kind: DocumentKind, date: Date) {
  const prefix = codePrefix(kind, date);
  const count = kind === "COUNT"
    ? await transaction.inventoryCountDocument.count({ where: { countCode: { startsWith: prefix } } })
    : kind === "TRANSFER"
      ? await transaction.inventoryTransferDocument.count({ where: { transferCode: { startsWith: prefix } } })
      : await transaction.inventoryDispatchDocument.count({ where: { dispatchCode: { startsWith: prefix } } });
  return `${prefix}${String(count + 1).padStart(3, "0")}`;
}

function clinicTodayDate() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  return new Date(`${today}T00:00:00.000Z`);
}

function inputDate(input: InventoryDocumentInput, kind: DocumentKind) { return dateValue(input, kind); }

function inputRefs(kind: DocumentKind, input: InventoryDocumentInput): Ref[] {
  if (kind === "COUNT") return (input as InventoryCountInput).lines;
  if (kind === "TRANSFER") return (input as InventoryTransferInput).lines.flatMap((line) => [
    { locationId: line.sourceLocationId, medicineId: line.medicineId, lotId: line.lotId },
    { locationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId },
  ]);
  return (input as InventoryDispatchInput).lines;
}

async function validateReferences(transaction: Transaction, refs: Ref[]) {
  const values = uniqueRefs(refs);
  const [locations, medicines, lots] = await Promise.all([
    transaction.location.findMany({ where: { id: { in: values.map((ref) => ref.locationId) } }, select: { id: true, active: true } }),
    transaction.medicine.findMany({ where: { id: { in: values.map((ref) => ref.medicineId) } }, select: { id: true, active: true } }),
    transaction.lot.findMany({ where: { id: { in: values.map((ref) => ref.lotId) } }, select: { id: true, medicineId: true } }),
  ]);
  const locationsById = new Map(locations.map((item) => [item.id, item]));
  const medicinesById = new Map(medicines.map((item) => [item.id, item]));
  const lotsById = new Map(lots.map((item) => [item.id, item]));
  for (const ref of values) {
    const location = locationsById.get(ref.locationId);
    const medicine = medicinesById.get(ref.medicineId);
    const lot = lotsById.get(ref.lotId);
    if (!location || !medicine || !lot || lot.medicineId !== ref.medicineId) throw new InventoryDocumentDomainError("NOT_FOUND", "Thuốc, lô hoặc vị trí trong phiếu không tồn tại.");
    if (!location.active || !medicine.active) throw new InventoryDocumentDomainError("CONFLICT", "Chỉ được chọn thuốc và vị trí đang hoạt động.");
  }
}

function validateUnique(kind: DocumentKind, input: InventoryDocumentInput) {
  const refs = kind === "COUNT"
    ? (input as InventoryCountInput).lines.map((line) => ({ locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId }))
    : kind === "DISPATCH"
      ? (input as InventoryDispatchInput).lines
      : (input as InventoryTransferInput).lines.map((line) => ({ locationId: line.sourceLocationId, medicineId: line.medicineId, lotId: line.lotId }));
  if (new Set(refs.map(keyOf)).size !== refs.length) throw new InventoryDocumentDomainError("VALIDATION_ERROR", "Không được lặp cùng dòng tồn trong một phiếu.");
}

async function getDocument(transaction: Transaction, kind: DocumentKind, id: string) {
  if (kind === "COUNT") return transaction.inventoryCountDocument.findUnique({ where: { id }, include: countInclude });
  if (kind === "TRANSFER") return transaction.inventoryTransferDocument.findUnique({ where: { id }, include: transferInclude });
  return transaction.inventoryDispatchDocument.findUnique({ where: { id }, include: dispatchInclude });
}

async function updateStatus(transaction: Transaction, kind: DocumentKind, id: string, status: "CANCELLED" | "CONFIRMED", fields: Record<string, unknown> = {}) {
  if (kind === "COUNT") return transaction.inventoryCountDocument.update({ where: { id }, data: { status, ...fields }, include: countInclude });
  if (kind === "TRANSFER") return transaction.inventoryTransferDocument.update({ where: { id }, data: { status, ...fields }, include: transferInclude });
  return transaction.inventoryDispatchDocument.update({ where: { id }, data: { status, ...fields }, include: dispatchInclude });
}

async function createDocument(transaction: Transaction, kind: DocumentKind, input: InventoryDocumentInput, createIdempotencyKey: string, createRequestHash: string) {
  const date = inputDate(input, kind);
  const code = await nextCode(transaction, kind, date);
  if (kind === "COUNT") {
    const count = input as InventoryCountInput;
    const stock = await transaction.stockByLocation.findMany({ where: { OR: count.lines.map((line) => ({ locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId })) }, select: { locationId: true, medicineId: true, lotId: true, qtyOnHand: true } });
    const stockByKey = new Map(stock.map((row) => [keyOf(row), row.qtyOnHand]));
    const lines = count.lines.map((line) => ({ ...line, expectedQty: stockByKey.get(keyOf(line)) ?? line.expectedQty ?? 0 }));
    if (lines.some((line) => !stockByKey.has(keyOf(line)))) throw new InventoryDocumentDomainError("NOT_FOUND", "Một hoặc nhiều dòng tồn không còn tồn tại.");
    return transaction.inventoryCountDocument.create({ data: { countCode: code, countDate: date, reason: count.reason, createIdempotencyKey, createRequestHash, lines: { create: lines } }, include: countInclude });
  }
  if (kind === "TRANSFER") {
    const transfer = input as InventoryTransferInput;
    return transaction.inventoryTransferDocument.create({ data: { transferCode: code, transferDate: date, reason: transfer.reason, createIdempotencyKey, createRequestHash, lines: { create: transfer.lines } }, include: transferInclude });
  }
  const dispatch = input as InventoryDispatchInput;
  return transaction.inventoryDispatchDocument.create({ data: { dispatchCode: code, dispatchDate: date, dispatchType: dispatch.dispatchType, supplierName: dispatch.supplierName?.trim() || null, reason: dispatch.reason, createIdempotencyKey, createRequestHash, lines: { create: dispatch.lines } }, include: dispatchInclude });
}

async function createAudit(transaction: Transaction, actorId: string, action: string, objectType: string, objectId: string, metadata: Record<string, unknown>) {
  await transaction.auditEvent.create({ data: { actorId, action, objectType, objectId, metadata: metadata as Prisma.InputJsonValue } });
}

async function applyDocumentLedger(transaction: Transaction, operationId: string | null, type: "DIEU_CHINH" | "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP", ref: Ref, delta: number, key: string, requestHash: string, actorId: string, reason: string, adjustmentId: string | null = null) {
  try {
    const result = await postLedgerEntryInTransaction(transaction, {
      type,
      locationId: ref.locationId,
      medicineId: ref.medicineId,
      lotId: ref.lotId,
      qtyDelta: delta,
      idempotencyKey: key,
      performedBy: actorId,
      reason,
    }, requestHash, { operationId, adjustmentId });
    return result.ledger;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "INSUFFICIENT_STOCK") {
      throw new InventoryDocumentDomainError("INSUFFICIENT_STOCK", "Không đủ tồn tại vị trí nguồn để xác nhận phiếu.");
    }
    throw error;
  }
}

async function confirmCount(transaction: Transaction, document: NonNullable<Awaited<ReturnType<typeof getDocument>>>, actorId: string, idempotencyKey: string, requestHash: string) {
  if (!("countCode" in document)) throw new InventoryDocumentDomainError("CONFLICT", "Loại phiếu không hợp lệ.");
  const countDocument = document as typeof document & { countCode: string; lines: Array<CountLineInput & { id: string; expectedQty: number; actualQty: number }> };
  const refs = countDocument.lines.map((line) => ({ locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId }));
  const stock = await transaction.stockByLocation.findMany({ where: { OR: refs }, select: { locationId: true, medicineId: true, lotId: true, qtyOnHand: true } });
  const stockByKey = new Map(stock.map((row) => [keyOf(row), row.qtyOnHand]));
  const items = countDocument.lines.map((line) => ({ locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, systemQty: stockByKey.get(keyOf(line)) ?? 0, actualQty: line.actualQty, delta: line.actualQty - (stockByKey.get(keyOf(line)) ?? 0) }));
  if (items.some((item) => !stockByKey.has(keyOf(item)) || item.systemQty !== countDocument.lines.find((line) => keyOf(line) === keyOf(item))?.expectedQty)) throw new InventoryDocumentDomainError("STALE_STOCK", "Số dư đã thay đổi sau khi lập phiếu. Vui lòng sửa lại phiếu và xem preview lại.");
  const adjustment = await transaction.inventoryAdjustmentRequest.create({ data: { idempotencyKey: `count:${countDocument.id}`, requestHash, reason: countDocument.reason, performedBy: actorId } });
  const ledgerIds: string[] = [];
  for (const [index, item] of items.entries()) {
    if (item.delta === 0) continue;
    const ledger = await applyDocumentLedger(transaction, null, "DIEU_CHINH", item, item.delta, `${adjustment.id}:${index}`, requestHash, actorId, countDocument.reason, adjustment.id);
    ledgerIds.push(ledger.id);
  }
  await transaction.inventoryAdjustmentRequest.update({ where: { id: adjustment.id }, data: { result: { items, ledgerIds } } });
  const updated = await updateStatus(transaction, "COUNT", countDocument.id, "CONFIRMED", { confirmIdempotencyKey: idempotencyKey, confirmRequestHash: requestHash, result: { items, ledgerIds } });
  await createAudit(transaction, actorId, "INVENTORY_COUNT_CONFIRMED", "InventoryCountDocument", countDocument.id, { countCode: countDocument.countCode, lineCount: items.length, ledgerIds });
  return { document: updated, items, ledgerIds, replayed: false };
}

async function confirmTransfer(transaction: Transaction, document: NonNullable<Awaited<ReturnType<typeof getDocument>>>, actorId: string, idempotencyKey: string, requestHash: string) {
  if (!("transferCode" in document)) throw new InventoryDocumentDomainError("CONFLICT", "Loại phiếu không hợp lệ.");
  const transferDocument = document as typeof document & { transferCode: string; lines: Array<TransferLineInput & { id: string }> };
  await validateReferences(transaction, transferDocument.lines.flatMap((line) => [{ locationId: line.sourceLocationId, medicineId: line.medicineId, lotId: line.lotId }, { locationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId }]));
  const operation = await transaction.inventoryOperationRequest.create({ data: { operationType: "TRANSFER", idempotencyKey: `transfer:${transferDocument.id}`, requestHash, reason: transferDocument.reason, performedBy: actorId } });
  const ledgerIds: string[] = [];
  for (const [index, line] of transferDocument.lines.entries()) {
    const source = { locationId: line.sourceLocationId, medicineId: line.medicineId, lotId: line.lotId };
    const destination = { locationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId };
    const sourceLedger = await applyDocumentLedger(transaction, operation.id, "CHUYEN_VI_TRI", source, -line.quantity, `${operation.id}:source:${index}`, requestHash, actorId, transferDocument.reason);
    const destinationLedger = await applyDocumentLedger(transaction, operation.id, "CHUYEN_VI_TRI", destination, line.quantity, `${operation.id}:destination:${index}`, requestHash, actorId, transferDocument.reason);
    ledgerIds.push(sourceLedger.id, destinationLedger.id);
  }
  const updated = await updateStatus(transaction, "TRANSFER", transferDocument.id, "CONFIRMED", { confirmIdempotencyKey: idempotencyKey, confirmRequestHash: requestHash, operationId: operation.id, result: { ledgerIds } });
  await createAudit(transaction, actorId, "INVENTORY_TRANSFER_CONFIRMED", "InventoryTransferDocument", transferDocument.id, { transferCode: transferDocument.transferCode, lineCount: transferDocument.lines.length, operationId: operation.id, ledgerIds });
  return { document: updated, ledgerIds, operationId: operation.id, replayed: false };
}

async function confirmDispatch(transaction: Transaction, document: NonNullable<Awaited<ReturnType<typeof getDocument>>>, actorId: string, idempotencyKey: string, requestHash: string) {
  if (!("dispatchCode" in document)) throw new InventoryDocumentDomainError("CONFLICT", "Loại phiếu không hợp lệ.");
  const dispatchDocument = document as typeof document & { dispatchCode: string; dispatchType: "HUY" | "TRA_NHA_CUNG_CAP"; lines: Array<DispatchLineInput & { id: string }> };
  await validateReferences(transaction, dispatchDocument.lines);
  const operationType = dispatchDocument.dispatchType === "HUY" ? "DISPOSE" : "SUPPLIER_RETURN";
  const movementType = dispatchDocument.dispatchType === "HUY" ? "HUY" : "TRA_NHA_CUNG_CAP";
  const operation = await transaction.inventoryOperationRequest.create({ data: { operationType, idempotencyKey: `dispatch:${dispatchDocument.id}`, requestHash, reason: dispatchDocument.reason, performedBy: actorId } });
  const ledgerIds: string[] = [];
  for (const [index, line] of dispatchDocument.lines.entries()) {
    const ledger = await applyDocumentLedger(transaction, operation.id, movementType, line, -line.quantity, `${operation.id}:source:${index}`, requestHash, actorId, dispatchDocument.reason);
    ledgerIds.push(ledger.id);
  }
  const updated = await updateStatus(transaction, "DISPATCH", dispatchDocument.id, "CONFIRMED", { confirmIdempotencyKey: idempotencyKey, confirmRequestHash: requestHash, operationId: operation.id, result: { ledgerIds } });
  await createAudit(transaction, actorId, "INVENTORY_DISPATCH_CONFIRMED", "InventoryDispatchDocument", dispatchDocument.id, { dispatchCode: dispatchDocument.dispatchCode, dispatchType: dispatchDocument.dispatchType, lineCount: dispatchDocument.lines.length, operationId: operation.id, ledgerIds });
  return { document: updated, ledgerIds, operationId: operation.id, replayed: false };
}

export class PrismaInventoryDocumentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(kind: DocumentKind, page: number, pageSize: number, search = "", codeDate = clinicTodayDate()) {
    const skip = (page - 1) * pageSize;
    const term = search.trim();
    const textFilter = term ? { OR: [{ reason: { contains: term, mode: "insensitive" as const } }, ...(kind === "COUNT" ? [{ countCode: { contains: term, mode: "insensitive" as const } }] : kind === "TRANSFER" ? [{ transferCode: { contains: term, mode: "insensitive" as const } }] : [{ dispatchCode: { contains: term, mode: "insensitive" as const } }]), { lines: { some: { medicine: { name: { contains: term, mode: "insensitive" as const } } } } }] } : undefined;
    const nextDocumentCode = await nextCode(this.prisma, kind, codeDate);
    if (kind === "COUNT") {
      const [items, total] = await Promise.all([this.prisma.inventoryCountDocument.findMany({ where: textFilter, include: countInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: pageSize }), this.prisma.inventoryCountDocument.count({ where: textFilter })]);
      return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), nextCode: nextDocumentCode };
    }
    if (kind === "TRANSFER") {
      const [items, total] = await Promise.all([this.prisma.inventoryTransferDocument.findMany({ where: textFilter, include: transferInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: pageSize }), this.prisma.inventoryTransferDocument.count({ where: textFilter })]);
      return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), nextCode: nextDocumentCode };
    }
    const [items, total] = await Promise.all([this.prisma.inventoryDispatchDocument.findMany({ where: textFilter, include: dispatchInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: pageSize }), this.prisma.inventoryDispatchDocument.count({ where: textFilter })]);
    return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), nextCode: nextDocumentCode };
  }

  async create(kind: DocumentKind, input: InventoryDocumentInput, actorId: string, createIdempotencyKey: string) {
    validateUnique(kind, input);
    const createRequestHash = documentRequestHash(kind, input, actorId, createIdempotencyKey);
    return this.prisma.$transaction(async (transaction) => {
      const existing = kind === "COUNT"
        ? await transaction.inventoryCountDocument.findUnique({ where: { createIdempotencyKey }, include: countInclude })
        : kind === "TRANSFER"
          ? await transaction.inventoryTransferDocument.findUnique({ where: { createIdempotencyKey }, include: transferInclude })
          : await transaction.inventoryDispatchDocument.findUnique({ where: { createIdempotencyKey }, include: dispatchInclude });
      if (existing) {
        if (existing.createRequestHash !== createRequestHash) throw new InventoryDocumentDomainError("IDEMPOTENCY_CONFLICT", "Idempotency key đã được dùng cho một phiếu khác.");
        return { item: existing, replayed: true };
      }
      await validateReferences(transaction, inputRefs(kind, input));
      const item = await createDocument(transaction, kind, input, createIdempotencyKey, createRequestHash);
      const code = kind === "COUNT" && "countCode" in item ? item.countCode : kind === "TRANSFER" && "transferCode" in item ? item.transferCode : "dispatchCode" in item ? item.dispatchCode : item.id;
      await createAudit(transaction, actorId, `INVENTORY_${kind}_CREATED`, kind === "COUNT" ? "InventoryCountDocument" : kind === "TRANSFER" ? "InventoryTransferDocument" : "InventoryDispatchDocument", item.id, { code });
      return { item, replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async update(kind: DocumentKind, id: string, input: InventoryDocumentInput, actorId: string) {
    validateUnique(kind, input);
    return this.prisma.$transaction(async (transaction) => {
      const current = await getDocument(transaction, kind, id);
      if (!current) throw new InventoryDocumentDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
      if (current.status !== "DRAFT") throw new InventoryDocumentDomainError("CONFLICT", "Chỉ phiếu Nháp mới được sửa.");
      await validateReferences(transaction, inputRefs(kind, input));
      const date = inputDate(input, kind);
      let updated;
      if (kind === "COUNT") {
        const value = input as InventoryCountInput;
        const stock = await transaction.stockByLocation.findMany({ where: { OR: value.lines.map((line) => ({ locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId })) }, select: { locationId: true, medicineId: true, lotId: true, qtyOnHand: true } });
        const stockByKey = new Map(stock.map((row) => [keyOf(row), row.qtyOnHand]));
        if (value.lines.some((line) => !stockByKey.has(keyOf(line)))) throw new InventoryDocumentDomainError("NOT_FOUND", "Một hoặc nhiều dòng tồn không còn tồn tại.");
        updated = await transaction.inventoryCountDocument.update({ where: { id }, data: { countDate: date, reason: value.reason, lines: { deleteMany: {}, create: value.lines.map((line) => ({ ...line, expectedQty: stockByKey.get(keyOf(line))! })) } }, include: countInclude });
      } else if (kind === "TRANSFER") {
        const value = input as InventoryTransferInput;
        updated = await transaction.inventoryTransferDocument.update({ where: { id }, data: { transferDate: date, reason: value.reason, lines: { deleteMany: {}, create: value.lines } }, include: transferInclude });
      } else {
        const value = input as InventoryDispatchInput;
        updated = await transaction.inventoryDispatchDocument.update({ where: { id }, data: { dispatchDate: date, dispatchType: value.dispatchType, supplierName: value.supplierName?.trim() || null, reason: value.reason, lines: { deleteMany: {}, create: value.lines } }, include: dispatchInclude });
      }
      await createAudit(transaction, actorId, `INVENTORY_${kind}_UPDATED`, kind === "COUNT" ? "InventoryCountDocument" : kind === "TRANSFER" ? "InventoryTransferDocument" : "InventoryDispatchDocument", id, {});
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async cancel(kind: DocumentKind, id: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await getDocument(transaction, kind, id);
      if (!current) throw new InventoryDocumentDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
      if (current.status !== "DRAFT") throw new InventoryDocumentDomainError("CONFLICT", "Chỉ phiếu Nháp mới được hủy trực tiếp.");
      const updated = await updateStatus(transaction, kind, id, "CANCELLED");
      await createAudit(transaction, actorId, `INVENTORY_${kind}_CANCELLED`, kind === "COUNT" ? "InventoryCountDocument" : kind === "TRANSFER" ? "InventoryTransferDocument" : "InventoryDispatchDocument", id, {});
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async confirm(kind: DocumentKind, id: string, actorId: string, idempotencyKey: string) {
    const requestHash = confirmationHash(kind, id, idempotencyKey, actorId);
    return this.prisma.$transaction(async (transaction) => {
      const current = await getDocument(transaction, kind, id);
      if (!current) throw new InventoryDocumentDomainError("NOT_FOUND", "Không tìm thấy phiếu kho.");
      if (current.status === "CONFIRMED") {
        if (current.confirmIdempotencyKey !== idempotencyKey || current.confirmRequestHash !== requestHash) throw new InventoryDocumentDomainError("IDEMPOTENCY_CONFLICT", "Phiếu đã xác nhận với một yêu cầu khác.");
        return { document: current, ledgerIds: Array.isArray(current.result) ? [] : (current.result && typeof current.result === "object" && "ledgerIds" in current.result ? current.result.ledgerIds : []), replayed: true };
      }
      if (current.status !== "DRAFT") throw new InventoryDocumentDomainError("CONFLICT", "Phiếu đã khóa hoặc đã hủy, không thể xác nhận.");
      if (kind === "COUNT") return confirmCount(transaction, current, actorId, idempotencyKey, requestHash);
      if (kind === "TRANSFER") return confirmTransfer(transaction, current, actorId, idempotencyKey, requestHash);
      return confirmDispatch(transaction, current, actorId, idempotencyKey, requestHash);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

export function documentRequestHash(kind: DocumentKind, input: InventoryDocumentInput, actorId: string, idempotencyKey: string) { return fingerprintInventoryDocument(kind, input, actorId, idempotencyKey); }
