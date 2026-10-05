import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { fingerprintLedgerCommand, type LedgerCommand } from "../domain/ledger-command";
import { InventoryReceiptDomainError } from "../domain/inventory-receipt-command";
import type { CloseReceiptResult, InventoryReceiptRepository, ReceiptFinalizeAction } from "../application/close-inventory-receipt";
import { postLedgerEntryInTransaction } from "./prisma-inventory-repository";
import type { UpdateInventoryReceiptRepository } from "../application/update-inventory-receipt";
import type { InventoryReceiptInput } from "../application/inventory-receipt-input";
import { clinicTodayDate } from "@/shared/clinic-date";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";

const receiptInclude = { location: true, lines: { include: { medicine: { select: { name: true, unitBase: true } } } } } as const;

export class PrismaInventoryReceiptRepository implements InventoryReceiptRepository, UpdateInventoryReceiptRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async closeReceipt(receiptId: string, actorId: string, action: ReceiptFinalizeAction): Promise<CloseReceiptResult> {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.inventoryReceipt.findUnique({ where: { id: receiptId }, include: { location: true, lines: true } });
      if (!receipt) throw new InventoryReceiptDomainError("NOT_FOUND", "Không tìm thấy phiếu nhập kho.");
      const idempotencyPrefix = `receipt:${receipt.id}:line:`;
      const existingLedgers = await tx.inventoryLedger.findMany({ where: { idempotencyKey: { startsWith: idempotencyPrefix } }, select: { id: true } });
      if (receipt.status === "CONFIRMED") {
        if (action === "CONFIRM") return { receiptId: receipt.id, status: "CONFIRMED", ledgerIds: existingLedgers.map((ledger) => ledger.id), replayed: true };
        throw new InventoryReceiptDomainError("CONFLICT", "Phiếu đã xác nhận nhập kho, không thể đóng lại.");
      }
      if (receipt.status === "CLOSED") {
        if (action === "CLOSE") return { receiptId: receipt.id, status: "CLOSED", ledgerIds: [], replayed: true };
        throw new InventoryReceiptDomainError("CONFLICT", "Phiếu đã đóng, không thể xác nhận nhập kho.");
      }
      if (action === "CLOSE") {
        await tx.inventoryReceipt.update({ where: { id: receipt.id }, data: { status: "CLOSED" } });
        await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CLOSED", objectType: "InventoryReceipt", objectId: receipt.id, metadata: { receiptCode: receipt.receiptCode, inventoryRecorded: false } } });
        return { receiptId: receipt.id, status: "CLOSED", ledgerIds: [], replayed: false };
      }
      if (!receipt.location.active) throw new InventoryReceiptDomainError("CONFLICT", "Không thể đóng phiếu tại vị trí đã ngưng sử dụng.");
      if (receipt.lines.length === 0) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Phiếu phải có ít nhất một detail thuốc.");
        const uniqueLineKeys = new Set<string>();
      const medicineIds = receipt.lines.map((line) => line.medicineId);
      const medicines = await tx.medicine.findMany({ where: { id: { in: medicineIds } }, select: { id: true, active: true } });
      const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
      const ledgerIds: string[] = [];
      for (const line of receipt.lines) {
        const medicine = medicineById.get(line.medicineId);
        if (!medicine?.active) throw new InventoryReceiptDomainError("CONFLICT", "Phiếu chứa thuốc đã ngừng sử dụng.");
        if (line.quantity <= 0 || line.purchasePrice < 0 || line.salePrice < 0 || line.expiredDate < receipt.receiptDate || line.expiredDate < clinicTodayDate()) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Detail có số lượng, giá hoặc hạn dùng không hợp lệ hoặc đã hết hạn.");
        const lineKey = `${line.medicineId}:${line.lotNumber}:${line.expiredDate.getTime()}`;
        if (uniqueLineKeys.has(lineKey)) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Không được lặp thuốc và số lô trong cùng phiếu.");
        uniqueLineKeys.add(lineKey);
        const lot = await tx.lot.findFirst({ where: { medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate } });
        const resolvedLot = lot ?? await tx.lot.create({ data: { medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: line.expiredDate, firstReceivedDate: receipt.receiptDate } });
        const command: LedgerCommand = { type: "NHAP", locationId: receipt.locationId, medicineId: line.medicineId, lotId: resolvedLot.id, qtyDelta: line.quantity, idempotencyKey: `${idempotencyPrefix}${line.id}`, performedBy: actorId };
        const ledger = await postLedgerEntryInTransaction(tx, command, fingerprintLedgerCommand(command));
        ledgerIds.push(ledger.ledger.id);
      }
      await tx.inventoryReceipt.update({ where: { id: receipt.id }, data: { status: "CONFIRMED" } });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CONFIRMED", objectType: "InventoryReceipt", objectId: receipt.id, metadata: { receiptCode: receipt.receiptCode, lineCount: receipt.lines.length, ledgerIds, inventoryRecorded: true } } });
      return { receiptId: receipt.id, status: "CONFIRMED", ledgerIds, replayed: false };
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
      const receiptCode = await allocateDocumentCode(tx, "RECEIPT", input.receiptDate);
      const item = await tx.inventoryReceipt.create({ data: { receiptCode, receiptDate: input.receiptDate, locationId: input.locationId, notes: input.notes, createIdempotencyKey, createRequestHash, lines: { create: input.lines } }, include: receiptInclude });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_CREATED", objectType: "InventoryReceipt", objectId: item.id, metadata: { receiptCode: item.receiptCode, lineCount: input.lines.length } } });
      return { item, replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async updateDraftReceipt(receiptId: string, actorId: string, input: InventoryReceiptInput) {
    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.inventoryReceipt.findUnique({ where: { id: receiptId }, select: { id: true, receiptCode: true, status: true } });
      if (!receipt) throw new InventoryReceiptDomainError("NOT_FOUND", "Không tìm thấy phiếu nhập kho.");
      if (receipt.status !== "DRAFT") throw new InventoryReceiptDomainError("CONFLICT", "Chỉ phiếu Nháp mới được sửa.");
      const [location, medicines] = await Promise.all([
        tx.location.findFirst({ where: { id: input.locationId, active: true }, select: { id: true } }),
        tx.medicine.findMany({ where: { id: { in: input.lines.map((line) => line.medicineId) }, active: true }, select: { id: true } }),
      ]);
      if (!location) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Vị trí không tồn tại hoặc đã ngưng sử dụng.");
      if (new Set(medicines.map((medicine) => medicine.id)).size !== new Set(input.lines.map((line) => line.medicineId)).size) throw new InventoryReceiptDomainError("VALIDATION_ERROR", "Detail chỉ được chọn thuốc đang sử dụng.");
      const updated = await tx.inventoryReceipt.update({
        where: { id: receiptId },
        data: {
          receiptDate: input.receiptDate,
          locationId: input.locationId,
          notes: input.notes,
          lines: { deleteMany: {}, create: input.lines },
        },
        include: { location: true, lines: { include: { medicine: { select: { name: true, unitBase: true } } } } },
      });
      await tx.auditEvent.create({ data: { actorId, action: "INVENTORY_RECEIPT_UPDATED", objectType: "InventoryReceipt", objectId: receiptId, metadata: { receiptCode: receipt.receiptCode, lineCount: input.lines.length } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
