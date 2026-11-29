import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type {
  InventoryRepository,
  PostLedgerResult,
} from "../application/post-ledger-entry";
import {
  InventoryDomainError,
  type LedgerCommand,
} from "../domain/ledger-command";
import { isSellableZone, STORAGE_CONDITIONS, ZONE_INFO, zoneAcceptsMedicine, type StorageCondition, type ZoneType } from "@/shared/storage-rules";
import { LOCATION_ZONE_SELECT, zoneOfLocation } from "./location-zone";

export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async postLedgerEntry(
    command: LedgerCommand,
    requestHash: string,
  ): Promise<PostLedgerResult> {
    return this.prisma.$transaction(
      async (transaction) => {
        return postLedgerEntryInTransaction(transaction, command, requestHash);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }
}

export async function postLedgerEntryInTransaction(
  transaction: Prisma.TransactionClient,
  command: LedgerCommand,
  requestHash: string,
  relations: { operationId?: string | null; adjustmentId?: string | null } = {},
  /**
   * `restock`: hoàn kho một giao dịch xuất cũ (hủy phiếu bán thuốc, mở lại/hủy phiếu khám theo quy trình cũ) về đúng lô/vị trí đã xuất.
   * Cố ý bỏ qua kiểm tra vị trí/thuốc đang hoạt động và quy tắc khu vực (ngoại lệ trong AGENTS.md): sửa sai lịch sử không nên bị chặn
   * bởi trạng thái hiện tại. Mọi bước còn lại (idempotency, cập nhật tồn không âm, ghi sổ cùng giao dịch) đi chung đường với ghi thường.
   */
  options: { restock?: boolean } = {},
): Promise<PostLedgerResult> {
  const existing = await transaction.inventoryLedger.findUnique({ where: { idempotencyKey: command.idempotencyKey } });
  if (existing) {
    if (existing.requestHash !== requestHash) throw new InventoryDomainError("IDEMPOTENCY_CONFLICT", "Idempotency key đã được dùng cho một yêu cầu khác.");
    return { ledger: existing, replayed: true };
  }
  const [location, lot] = await Promise.all([
    transaction.location.findUnique({ where: { id: command.locationId }, select: { id: true, active: true, ...LOCATION_ZONE_SELECT } }),
    transaction.lot.findFirst({ where: { id: command.lotId, medicineId: command.medicineId }, select: { id: true, medicine: { select: { active: true, storageCondition: true } } } }),
  ]);
  if (!location || !lot) throw new InventoryDomainError("VALIDATION_ERROR", "Vị trí, thuốc hoặc lô không hợp lệ.");
  if (options.restock) {
    if (command.type !== "NHAP" || command.qtyDelta <= 0) throw new InventoryDomainError("VALIDATION_ERROR", "Hoàn kho chỉ nhận bút toán NHAP số lượng dương.");
  } else {
    if (!location.active || !lot.medicine.active) throw new InventoryDomainError("INACTIVE_REFERENCE", "Chỉ được ghi nhận biến động tại vị trí và thuốc đang hoạt động.");
    assertZoneRules(zoneOfLocation(location)?.zoneType ?? null, command, lot.medicine.storageCondition);
  }
  await transaction.$executeRaw(Prisma.sql`
    INSERT INTO "stock_by_location" ("id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at")
    VALUES (gen_random_uuid(), ${command.locationId}::uuid, ${command.medicineId}::uuid, ${command.lotId}::uuid, 0, CURRENT_TIMESTAMP)
    ON CONFLICT ("location_id", "medicine_id", "lot_id") DO NOTHING
  `);
  const updatedStock = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    UPDATE "stock_by_location" SET "qty_on_hand" = "qty_on_hand" + ${command.qtyDelta}, "updated_at" = CURRENT_TIMESTAMP
    WHERE "location_id" = ${command.locationId}::uuid AND "medicine_id" = ${command.medicineId}::uuid AND "lot_id" = ${command.lotId}::uuid AND "qty_on_hand" + ${command.qtyDelta} >= 0
    RETURNING "id"
  `);
  if (updatedStock.length === 0) throw new InventoryDomainError("INSUFFICIENT_STOCK", "Không đủ tồn kho để thực hiện giao dịch.");
  const ledger = await transaction.inventoryLedger.create({ data: { type: command.type, locationId: command.locationId, medicineId: command.medicineId, lotId: command.lotId, qtyDelta: command.qtyDelta, idempotencyKey: command.idempotencyKey, requestHash, performedBy: command.performedBy, reason: command.reason ?? null, operationId: relations.operationId ?? null, adjustmentId: relations.adjustmentId ?? null } });
  return { ledger, replayed: false };
}

/** Quy tắc khu vực GPP: không xuất bán từ khu biệt trữ/trả về/thu hồi; nhập hàng chỉ vào khu có điều kiện bảo quản phù hợp với thuốc. */
function assertZoneRules(zoneType: string | null, command: LedgerCommand, storageCondition: string) {
  if (!zoneType) return;
  const zoneLabel = ZONE_INFO[zoneType as ZoneType]?.label ?? zoneType;
  if (command.type === "XUAT" && command.qtyDelta < 0 && !isSellableZone(zoneType)) {
    throw new InventoryDomainError("VALIDATION_ERROR", `${zoneLabel} không được xuất bán. Chuyển hàng sang khu thường trước khi xuất.`);
  }
  const condition = (STORAGE_CONDITIONS as readonly string[]).includes(storageCondition) ? (storageCondition as StorageCondition) : "NORMAL";
  if ((command.type === "NHAP" || command.type === "CHUYEN_VI_TRI") && command.qtyDelta > 0 && !zoneAcceptsMedicine(zoneType, condition)) {
    throw new InventoryDomainError("VALIDATION_ERROR", `Thuốc yêu cầu bảo quản điều kiện ${condition === "COLD" ? "lạnh" : condition === "COOL" ? "mát" : "thường"}, không nhập được vào ${zoneLabel.toLowerCase()}.`);
  }
}
