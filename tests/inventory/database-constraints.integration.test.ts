import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

const prisma = getPrismaClient();

async function seedReferences() {
  const [medicine, otherMedicine, location] = await Promise.all([
    prisma.medicine.create({
      data: { name: "Paracetamol", unitBase: "PIECE" },
    }),
    prisma.medicine.create({
      data: { name: "Amoxicillin", unitBase: "PIECE" },
    }),
    prisma.location.create({
      data: {
        code: `LOC-${randomUUID()}`,
        warehouse: "Kho chính",
        storageType: "THUONG",
      },
    }),
  ]);
  const lot = await prisma.lot.create({
    data: { medicineId: medicine.id, lotNumber: `LOT-${randomUUID()}` },
  });

  return { medicine, otherMedicine, location, lot };
}

beforeEach(async () => {
  await resetTestDatabase(prisma);
});

afterAll(async () => {
  await resetTestDatabase(prisma);
});

describe("database constraints của inventory", () => {
  it("CHECK chặn ledger có dấu qty_delta sai khi bypass application", async () => {
    const { medicine, location, lot } = await seedReferences();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by"
        ) VALUES (
          gen_random_uuid(), 'NHAP'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, -1, ${randomUUID()},
          ${"a".repeat(64)}, 'constraint-test'
        )
      `),
    ).rejects.toThrow();
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("CHECK chặn stock âm khi bypass application", async () => {
    const { medicine, location, lot } = await seedReferences();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "stock_by_location" (
          "id", "location_id", "medicine_id", "lot_id", "qty_on_hand"
        ) VALUES (
          gen_random_uuid(), ${location.id}::uuid, ${medicine.id}::uuid,
          ${lot.id}::uuid, -1
        )
      `),
    ).rejects.toThrow();
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("composite FK chặn cặp lô và thuốc không khớp", async () => {
    const { otherMedicine, location, lot } = await seedReferences();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "stock_by_location" (
          "id", "location_id", "medicine_id", "lot_id", "qty_on_hand"
        ) VALUES (
          gen_random_uuid(), ${location.id}::uuid, ${otherMedicine.id}::uuid,
          ${lot.id}::uuid, 1
        )
      `),
    ).rejects.toThrow();
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("unique constraint chặn trùng lô cùng số lô khi hạn dùng đều NULL", async () => {
    const { medicine } = await seedReferences();
    await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-NO-EXPIRY" } });
    await expect(
      prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-NO-EXPIRY" } }),
    ).rejects.toThrow();
    expect(await prisma.lot.count({ where: { medicineId: medicine.id, lotNumber: "LOT-NO-EXPIRY" } })).toBe(1);
  });

  it("unique constraint chặn hai stock row cùng khóa", async () => {
    const { medicine, location, lot } = await seedReferences();
    const insertStock = () =>
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "stock_by_location" (
          "id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at"
        ) VALUES (
          gen_random_uuid(), ${location.id}::uuid, ${medicine.id}::uuid,
          ${lot.id}::uuid, 1, now()
        )
      `);

    await insertStock();
    await expect(insertStock()).rejects.toThrow();
    expect(await prisma.stockByLocation.count()).toBe(1);
  });

  it("unique constraint chặn idempotency key ledger trùng", async () => {
    const { medicine, location, lot } = await seedReferences();
    const idempotencyKey = randomUUID();
    const insertLedger = () =>
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by"
        ) VALUES (
          gen_random_uuid(), 'NHAP'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 1, ${idempotencyKey},
          ${"b".repeat(64)}, 'constraint-test'
        )
      `);

    await insertLedger();
    await expect(insertLedger()).rejects.toThrow();
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("trigger append-only chặn UPDATE và DELETE ledger dù bypass application", async () => {
    const { medicine, location, lot } = await seedReferences();
    const idempotencyKey = randomUUID();
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "inventory_ledger" (
        "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
        "idempotency_key", "request_hash", "performed_by"
      ) VALUES (
        gen_random_uuid(), 'NHAP'::"InventoryMovementType", ${location.id}::uuid,
        ${medicine.id}::uuid, ${lot.id}::uuid, 5, ${idempotencyKey},
        ${"b".repeat(64)}, 'constraint-test'
      )
    `);

    await expect(
      prisma.$executeRaw(Prisma.sql`UPDATE "inventory_ledger" SET "qty_delta" = 50 WHERE "idempotency_key" = ${idempotencyKey}`),
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.inventoryLedger.update({ where: { idempotencyKey }, data: { reason: "sửa lịch sử" } }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw(Prisma.sql`DELETE FROM "inventory_ledger" WHERE "idempotency_key" = ${idempotencyKey}`),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.inventoryLedger.deleteMany()).rejects.toThrow();

    const ledger = await prisma.inventoryLedger.findUniqueOrThrow({ where: { idempotencyKey } });
    expect(ledger.qtyDelta).toBe(5);
    expect(ledger.reason).toBeNull();
  });

  it("CHECK chặn DIEU_CHINH có qty_delta bằng 0 dù bypass application", async () => {
    const { medicine, location, lot } = await seedReferences();
    const adjustment = await prisma.inventoryAdjustmentRequest.create({
      data: {
        idempotencyKey: randomUUID(),
        requestHash: "c".repeat(64),
        reason: "Kiểm kê constraint",
        performedBy: "constraint-test",
      },
    });

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "adjustment_id"
        ) VALUES (
          gen_random_uuid(), 'DIEU_CHINH'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 0, ${randomUUID()},
          ${"d".repeat(64)}, 'constraint-test', 'Kiểm kê constraint', ${adjustment.id}::uuid
        )
      `),
    ).rejects.toThrow();
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("CHECK bắt buộc operation reference cho movement mới và chỉ cho phép HUY dương khi là reversal", async () => {
    const { medicine, location, lot } = await seedReferences();
    await expect(
      prisma.inventoryOperationRequest.create({
        data: {
          operationType: "DISPOSE",
          idempotencyKey: randomUUID(),
          requestHash: "e".repeat(64),
          reason: "   ",
          performedBy: "constraint-test",
        },
      }),
    ).rejects.toThrow();
    const operation = await prisma.inventoryOperationRequest.create({
      data: {
        operationType: "DISPOSE",
        idempotencyKey: randomUUID(),
        requestHash: "e".repeat(64),
        reason: "Constraint operation",
        performedBy: "constraint-test",
      },
    });

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason"
        ) VALUES (
          gen_random_uuid(), 'HUY'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, -1, ${randomUUID()},
          ${"f".repeat(64)}, 'constraint-test', 'Thiếu operation'
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "operation_id", "is_reversal"
        ) VALUES (
          gen_random_uuid(), 'HUY'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 1, ${randomUUID()},
          ${"g".repeat(64)}, 'constraint-test', 'Đảo bút toán', ${operation.id}::uuid, false
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "operation_id", "is_reversal"
        ) VALUES (
          gen_random_uuid(), 'HUY'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 0, ${randomUUID()},
          ${"i".repeat(64)}, 'constraint-test', 'Đảo rỗng', ${operation.id}::uuid, true
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "is_reversal"
        ) VALUES (
          gen_random_uuid(), 'NHAP'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 1, ${randomUUID()},
          ${"j".repeat(64)}, 'legacy', true
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "operation_id"
        ) VALUES (
          gen_random_uuid(), 'CHUYEN_VI_TRI'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 1, ${randomUUID()},
          ${"k".repeat(64)}, 'constraint-test', 'Sai operation type', ${operation.id}::uuid
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "operation_id", "is_reversal"
        ) VALUES (
          gen_random_uuid(), 'HUY'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, 1, ${randomUUID()},
          ${"i".repeat(64)}, 'constraint-test', 'Đảo sai operation', ${operation.id}::uuid, true
        )
      `),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "inventory_ledger" (
          "id", "type", "location_id", "medicine_id", "lot_id", "qty_delta",
          "idempotency_key", "request_hash", "performed_by", "reason", "operation_id"
        ) VALUES (
          gen_random_uuid(), 'HUY'::"InventoryMovementType", ${location.id}::uuid,
          ${medicine.id}::uuid, ${lot.id}::uuid, -1, ${randomUUID()},
          ${"j".repeat(64)}, 'constraint-test', '   ', ${operation.id}::uuid
        )
      `),
    ).rejects.toThrow();

    expect(await prisma.inventoryLedger.count()).toBe(0);
  });
});
