import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type {
  InventoryRepository,
  PostLedgerResult,
} from "../application/post-ledger-entry";
import {
  InventoryDomainError,
  type LedgerCommand,
} from "../domain/ledger-command";

export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async postLedgerEntry(
    command: LedgerCommand,
    requestHash: string,
  ): Promise<PostLedgerResult> {
    return this.prisma.$transaction(
      async (transaction) => {
        const existing = await transaction.inventoryLedger.findUnique({
          where: { idempotencyKey: command.idempotencyKey },
        });

        if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new InventoryDomainError(
              "IDEMPOTENCY_CONFLICT",
              "Idempotency key đã được dùng cho một yêu cầu khác.",
            );
          }

          return { ledger: existing, replayed: true };
        }

        const [location, lot] = await Promise.all([
          transaction.location.findUnique({
            where: { id: command.locationId },
            select: { id: true },
          }),
          transaction.lot.findFirst({
            where: {
              id: command.lotId,
              medicineId: command.medicineId,
            },
            select: { id: true },
          }),
        ]);

        if (!location || !lot) {
          throw new InventoryDomainError(
            "VALIDATION_ERROR",
            "Vị trí, thuốc hoặc lô không hợp lệ.",
          );
        }

        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "stock_by_location" (
            "id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at"
          )
          VALUES (
            gen_random_uuid(), ${command.locationId}::uuid, ${command.medicineId}::uuid,
            ${command.lotId}::uuid, 0, CURRENT_TIMESTAMP
          )
          ON CONFLICT ("location_id", "medicine_id", "lot_id") DO NOTHING
        `);

        const updatedStock = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          UPDATE "stock_by_location"
          SET
            "qty_on_hand" = "qty_on_hand" + ${command.qtyDelta},
            "updated_at" = CURRENT_TIMESTAMP
          WHERE
            "location_id" = ${command.locationId}::uuid
            AND "medicine_id" = ${command.medicineId}::uuid
            AND "lot_id" = ${command.lotId}::uuid
            AND "qty_on_hand" + ${command.qtyDelta} >= 0
          RETURNING "id"
        `);

        if (updatedStock.length === 0) {
          throw new InventoryDomainError(
            "INSUFFICIENT_STOCK",
            "Không đủ tồn kho để thực hiện giao dịch.",
          );
        }

        const ledger = await transaction.inventoryLedger.create({
          data: {
            type: command.type,
            locationId: command.locationId,
            medicineId: command.medicineId,
            lotId: command.lotId,
            qtyDelta: command.qtyDelta,
            idempotencyKey: command.idempotencyKey,
            requestHash,
            performedBy: command.performedBy,
          },
        });

        return { ledger, replayed: false };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }
}
