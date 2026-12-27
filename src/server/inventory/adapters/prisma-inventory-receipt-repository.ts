import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { fingerprintLedgerCommand, type LedgerCommand } from "../domain/ledger-command";
import { InventoryReceiptDomainError } from "../domain/inventory-receipt-command";
import type { CloseReceiptResult, InventoryReceiptRepository, ReceiptFinalizeAction } from "../application/close-inventory-receipt";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";
import type { UpdateInventoryReceiptRepository } from "../application/update-inventory-receipt";
import type { InventoryReceiptInput } from "../application/inventory-receipt-input";
import { clinicTodayDate } from "@/shared/clinic-date";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";

const locationSelect = { id: true, code: true, level: true, warehouse: true, shelfCode: true, active: true } as const;
/** Dòng kèm thuốc và các phân bổ vị trí; dùng chung cho tạo, sửa và danh sách. */
export const receiptLinesInclude = { include: { medicine: { select: { name: true, unitBase: true, prescribingUnit: true } }, allocations: { include: { location: { select: locationSelect } }, orderBy: { id: "asc" as const } } }, orderBy: { id: "asc" as const } } as const;
const receiptInclude = { supplier: { select: { id: true, name: true } }, lines: receiptLinesInclude } as const;
const linesCreate = (lines: InventoryReceiptInput["lines"]) => lines.map(({ allocations, ...line }) => ({ ...line, allocations: { create: allocations } }));

async function assertSupplierExists(tx: Prisma.TransactionClient, supplierId: string | null) {
  if (supplierId && !(await tx.supplier.findUnique({ where: { id: supplierId }, select: { id: true } }))) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Nhà cung cấp không tồn tại.");
}

/** Vị trí của mọi phân bổ phải tồn tại và đang hoạt động. */
async function assertLocationsActive(tx: Prisma.TransactionClient, lines: InventoryReceiptInput["lines"]) {
  const ids = [...new Set(lines.flatMap((line) => line.allocations.map((item) => item.locationId)))];
  if (ids.length === 0) return;
  const found = await tx.location.count({ where: { id: { in: ids }, active: true } });
  if (found !== ids.length) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Vị trí không tồn tại hoặc đã ngưng sử dụng.");
}

export class PrismaInventoryReceiptRepository implements InventoryReceiptRepository, UpdateInventoryReceiptRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async closeReceipt(receiptId: string, actorId: string, action: ReceiptFinalizeAction): Promise<CloseReceiptResult> {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.inventoryReceipt.findUnique({ where: { id: receiptId }, include: { lines: { include: { allocations: { include: { location: { select: { code: true, active: true } } } } } } } });
      if (!receipt) throw new InventoryReceiptDomainError("NOT_FOUND", "Không tìm thấy phiếu nhập kho.");
      const idempotencyPrefix = `receipt:${receipt.id}:line:`;
      const existingLedgers = await tx.inventoryLedger.findMany({ where: { idempotencyKey: { startsWith: idempotencyPrefix } }, select: { id: true } });
      if (receipt.status === "CONFIRMED") {
        if (action === "CONFIRM") return { receiptId: receipt.id, status: "CONFIRMED", ledgerIds: existingLedgers.map((ledger) => ledger.id), replayed: true };
        throw new InventoryReceiptDomainError("CONFLICT", "Phiếu đã xác nhận nhập kho, không thể đóng lại.");
      }
      if (receipt.status === "CANCELLED") throw new InventoryReceiptDomainError("CONFLICT", "Phiếu đã hủy, không thể xác nhận hay đóng lại.");
      if (receipt.status === "CLOSED") {
        if (action === "CLOSE") return { receiptId: receipt.id, status: "CLOSED", ledgerIds: [], replayed: true };
        throw new InventoryReceiptDomainError("CONFLICT", "Phiếu đã đóng, không thể xác nhận nhập kho.");
      }
      if (action === "CLOSE") {
        await tx.inventoryReceipt.update({ where: { id: receipt.id }, data: { status: "CLOSED" } });
        await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CLOSED", objectType: "InventoryReceipt", objectId: receipt.id, metadata: { receiptCode: receipt.receiptCode, inventoryRecorded: false } } });
        return { receiptId: receipt.id, status: "CLOSED", ledgerIds: [], replayed: false };
      }
      if (receipt.lines.length === 0) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Phiếu phải có ít nhất một detail thuốc.");
        const uniqueLineKeys = new Set<string>();
      const medicineIds = receipt.lines.map((line) => line.medicineId);
      const medicines = await tx.medicine.findMany({ where: { id: { in: medicineIds } }, select: { id: true, active: true, name: true } });
      const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
      const medicineNameById = new Map(medicines.map((medicine) => [medicine.id, medicine.name]));
      const ledgerIds: string[] = [];
      for (const line of receipt.lines) {
        const medicine = medicineById.get(line.medicineId);
        if (!medicine?.active) throw new InventoryReceiptDomainError("CONFLICT", "Phiếu chứa thuốc đã ngừng sử dụng.");
        if (line.quantity <= 0 || line.purchasePrice < 0 || line.expiredDate < receipt.receiptDate || line.expiredDate <= clinicTodayDate()) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Detail có số lượng, giá hoặc hạn dùng không hợp lệ hoặc đã hết hạn (hạn dùng phải sau hôm nay).");
        const lineKey = `${line.medicineId}:${line.lotNumber}:${line.expiredDate.getTime()}`;
        if (uniqueLineKeys.has(lineKey)) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Không được lặp thuốc và số lô trong cùng phiếu.");
        uniqueLineKeys.add(lineKey);
        const lot = await tx.lot.findFirst({ where: { medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate } });
        const resolvedLot = lot ?? await tx.lot.create({ data: { medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate, firstReceivedDate: receipt.receiptDate } });
        // Xác nhận chỉ khi dòng đã chia đủ vị trí: mỗi phân bổ là một bút toán NHAP tại vị trí đó.
        const allocated = line.allocations.reduce((sum, item) => sum + item.quantity, 0);
        if (allocated !== line.quantity) throw new InventoryReceiptDomainError("VALIDATION_ERROR", `Dòng "${medicineNameById.get(line.medicineId) ?? "thuốc"}" mới chia ${allocated}/${line.quantity} vào vị trí. Chia đủ số lượng trước khi xác nhận.`);
        for (const allocation of line.allocations) {
          if (!allocation.location.active) throw new InventoryReceiptDomainError("CONFLICT", `Không thể nhập vào vị trí ${allocation.location.code} đã ngưng sử dụng.`);
          const command: LedgerCommand = { type: "NHAP", locationId: allocation.locationId, medicineId: line.medicineId, lotId: resolvedLot.id, qtyDelta: allocation.quantity, idempotencyKey: `${idempotencyPrefix}${allocation.id}`, performedBy: actorId };
          const ledger = await postLedgerEntryInTransaction(tx, command, fingerprintLedgerCommand(command));
          ledgerIds.push(ledger.ledger.id);
        }
      }
      await tx.inventoryReceipt.update({ where: { id: receipt.id }, data: { status: "CONFIRMED" } });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CONFIRMED", objectType: "InventoryReceipt", objectId: receipt.id, metadata: { receiptCode: receipt.receiptCode, lineCount: receipt.lines.length, ledgerIds, inventoryRecorded: true } } });
      return { receiptId: receipt.id, status: "CONFIRMED", ledgerIds, replayed: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /**
   * Hủy phiếu nhập đã xác nhận (D59). Sổ kho không cho dòng NHAP âm, nên mỗi bút toán nhập của phiếu được đảo bằng một dòng điều chỉnh
   * (DIEU_CHINH) âm cùng lô, cùng vị trí, gom trong một yêu cầu điều chỉnh `receipt-void:<id>`. Không chặn theo vị trí/thuốc đã ngừng
   * dùng (sửa sai lịch sử). Hàng đã bán, chuyển hoặc xuất một phần thì không đủ tồn để đảo: từ chối cả phiếu. Phiếu đã hủy thì trả lại
   * kết quả cũ.
   */
  async voidReceipt(receiptId: string, actorId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.inventoryReceipt.findUnique({ where: { id: receiptId }, select: { id: true, receiptCode: true, status: true, voidedAt: true } });
      if (!receipt) throw new InventoryReceiptDomainError("NOT_FOUND", "Không tìm thấy phiếu nhập kho.");
      if (receipt.status === "CANCELLED" && receipt.voidedAt) return { receiptId: receipt.id, status: "CANCELLED" as const, ledgerIds: [] as string[], replayed: true };
      if (receipt.status !== "CONFIRMED") throw new InventoryReceiptDomainError("CONFLICT", "Chỉ hủy được phiếu đã xác nhận nhập kho. Phiếu nháp thì đóng phiếu.");
      const fullReason = `Hủy phiếu nhập ${receipt.receiptCode}: ${reason}`;
      const requestHash = createHash("sha256").update(JSON.stringify(["receipt-void", receipt.id, reason])).digest("hex");
      const originals = await tx.inventoryLedger.findMany({ where: { idempotencyKey: { startsWith: `receipt:${receipt.id}:line:` }, type: "NHAP" }, orderBy: { performedAt: "asc" } });
      const adjustment = await tx.inventoryAdjustmentRequest.create({ data: { idempotencyKey: `receipt-void:${receipt.id}`, requestHash, reason: fullReason, performedBy: actorId } });
      const ledgerIds: string[] = [];
      for (const [index, original] of originals.entries()) {
        const updated = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          UPDATE "stock_by_location" SET "qty_on_hand" = "qty_on_hand" - ${original.qtyDelta}, "updated_at" = CURRENT_TIMESTAMP
           WHERE "location_id" = ${original.locationId}::uuid AND "medicine_id" = ${original.medicineId}::uuid AND "lot_id" = ${original.lotId}::uuid
             AND "qty_on_hand" - ${original.qtyDelta} >= 0
          RETURNING "id"`);
        if (updated.length === 0) throw new InventoryReceiptDomainError("CONFLICT", "Hàng của phiếu này đã được bán, chuyển hoặc xuất một phần nên không hủy được. Dùng phiếu kiểm kê để điều chỉnh.");
        const ledger = await tx.inventoryLedger.create({ data: { type: "DIEU_CHINH", locationId: original.locationId, medicineId: original.medicineId, lotId: original.lotId, qtyDelta: -original.qtyDelta, idempotencyKey: `${adjustment.id}:${index}`, requestHash, performedBy: actorId, reason: fullReason, adjustmentId: adjustment.id } });
        ledgerIds.push(ledger.id);
      }
      await tx.inventoryAdjustmentRequest.update({ where: { id: adjustment.id }, data: { result: { receiptId: receipt.id, ledgerIds } } });
      await tx.inventoryReceipt.update({ where: { id: receipt.id }, data: { status: "CANCELLED", voidReason: reason, voidedAt: new Date(), voidedBy: actorId } });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_VOIDED", objectType: "InventoryReceipt", objectId: receipt.id, metadata: { receiptCode: receipt.receiptCode, reason, ledgerIds } } });
      return { receiptId: receipt.id, status: "CANCELLED" as const, ledgerIds, replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createDraftReceipt(actorId: string, input: InventoryReceiptInput, createIdempotencyKey: string, createRequestHash: string) {
    // Read Committed: cấp mã bằng INSERT ... ON CONFLICT DO UPDATE chờ lock thay vì lỗi serialization; phiếu nháp chưa ghi tồn kho.
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.inventoryReceipt.findUnique({ where: { createIdempotencyKey }, include: receiptInclude });
      if (existing) {
        if (existing.createRequestHash !== createRequestHash) throw new InventoryReceiptDomainError("CONFLICT", "Idempotency key đã được dùng cho một phiếu nhập khác.");
        return { item: existing, replayed: true };
      }
      await assertLocationsActive(tx, input.lines);
      await assertSupplierExists(tx, input.supplierId);
      const receiptCode = await allocateDocumentCode(tx, "RECEIPT", input.receiptDate);
      const item = await tx.inventoryReceipt.create({ data: { receiptCode, receiptDate: input.receiptDate, notes: input.notes, supplierId: input.supplierId, createIdempotencyKey, createRequestHash, lines: { create: linesCreate(input.lines) } }, include: receiptInclude });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CREATED", objectType: "InventoryReceipt", objectId: item.id, metadata: { receiptCode: item.receiptCode, lineCount: input.lines.length } } });
      return { item, replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async updateDraftReceipt(receiptId: string, actorId: string, input: InventoryReceiptInput) {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.inventoryReceipt.findUnique({ where: { id: receiptId }, select: { id: true, receiptCode: true, status: true } });
      if (!receipt) throw new InventoryReceiptDomainError("NOT_FOUND", "Không tìm thấy phiếu nhập kho.");
      if (receipt.status !== "DRAFT") throw new InventoryReceiptDomainError("CONFLICT", "Chỉ phiếu Nháp mới được sửa.");
      const medicines = await tx.medicine.findMany({ where: { id: { in: input.lines.map((line) => line.medicineId) }, active: true }, select: { id: true } });
      await assertLocationsActive(tx, input.lines);
      await assertSupplierExists(tx, input.supplierId);
      if (new Set(medicines.map((medicine) => medicine.id)).size !== new Set(input.lines.map((line) => line.medicineId)).size) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Detail chỉ được chọn thuốc đang sử dụng.");
      const updated = await tx.inventoryReceipt.update({
        where: { id: receiptId },
        data: {
          receiptDate: input.receiptDate,
          notes: input.notes,
          supplierId: input.supplierId,
          lines: { deleteMany: {}, create: linesCreate(input.lines) },
        },
        include: receiptInclude,
      });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_UPDATED", objectType: "InventoryReceipt", objectId: receiptId, metadata: { receiptCode: receipt.receiptCode, lineCount: input.lines.length } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

export type ReceiptTrace = { createdBy: string | null; createdAt: string | null; updatedBy: string | null; updatedAt: string | null };

/**
 * Truy vết người tạo và người cập nhật gần nhất của phiếu nhập, suy ra từ nhật ký audit (không lưu cột riêng để khỏi lệch nguồn):
 * tạo = sự kiện CREATED đầu tiên, cập nhật gần nhất = sự kiện mới nhất (sửa nháp, xác nhận hoặc đóng).
 */
export async function loadReceiptTrace(db: Pick<PrismaClient, "auditEvent">, receiptIds: string[]): Promise<Map<string, ReceiptTrace>> {
  const result = new Map<string, ReceiptTrace>();
  if (receiptIds.length === 0) return result;
  const events = await db.auditEvent.findMany({
    where: { objectType: "InventoryReceipt", objectId: { in: receiptIds }, action: { in: ["INVENTORY_RECEIPT_CREATED", "INVENTORY_RECEIPT_UPDATED", "INVENTORY_RECEIPT_CONFIRMED", "INVENTORY_RECEIPT_CLOSED", "INVENTORY_RECEIPT_VOIDED"] } },
    orderBy: { createdAt: "asc" }, select: { objectId: true, action: true, createdAt: true, actor: { select: { displayName: true } } },
  });
  for (const event of events) {
    if (!event.objectId) continue;
    const current = result.get(event.objectId) ?? { createdBy: null, createdAt: null, updatedBy: null, updatedAt: null };
    if (event.action === "INVENTORY_RECEIPT_CREATED" && current.createdAt === null) { current.createdBy = event.actor?.displayName ?? null; current.createdAt = event.createdAt.toISOString(); }
    current.updatedBy = event.actor?.displayName ?? null; current.updatedAt = event.createdAt.toISOString();
    result.set(event.objectId, current);
  }
  return result;
}
