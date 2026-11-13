import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { resetTestDatabase } from "./test-database";

const prisma = getPrismaClient();

async function seedReceipt(expiredDate: Date) {
  const doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ test", passwordHash: "hash" } });
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc ${randomUUID()}`, unitBase: "BOX", purchasePrice: 1000, price: 1200 } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "THUONG", level: 1 } });
  const receiptDate = new Date();
  const receipt = await prisma.inventoryReceipt.create({ data: { receiptCode: `NK${randomUUID().slice(0, 6)}`, receiptDate, lines: { create: { medicineId: medicine.id, lotNumber: `LOT-${randomUUID()}`, expiredDate, quantity: 10, purchasePrice: 1000, allocations: { create: [{ locationId: location.id, quantity: 10 }] } } } } });
  return { doctor, medicine, location, receipt };
}

beforeEach(async () => { await resetTestDatabase(prisma); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("closeInventoryReceipt", () => {
  it("đóng phiếu trong một transaction, tạo lô, ledger, tồn và audit", async () => {
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
    const seed = await seedReceipt(expiry);
    const repository = new PrismaInventoryReceiptRepository(prisma);

    const result = await finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository);

    expect(result).toMatchObject({ receiptId: seed.receipt.id, status: "CONFIRMED", replayed: false, ledgerIds: [expect.any(String)] });
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: seed.receipt.id } })).toMatchObject({ status: "CONFIRMED" });
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect(await prisma.lot.count()).toBe(1);
    expect(await prisma.stockByLocation.findFirstOrThrow()).toMatchObject({ locationId: seed.location.id, medicineId: seed.medicine.id, qtyOnHand: 10 });
    expect(await prisma.auditEvent.findFirst({ where: { action: "INVENTORY_RECEIPT_CONFIRMED", objectId: seed.receipt.id } })).toMatchObject({ actorId: seed.doctor.id });
  });

  it("xác nhận đủ tất cả detail trong một phiếu", async () => {
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
    const seed = await seedReceipt(expiry);
    await prisma.inventoryReceiptLine.create({ data: { receiptId: seed.receipt.id, medicineId: seed.medicine.id, lotNumber: `LOT-SECOND-${randomUUID()}`, expiredDate: expiry, quantity: 7, purchasePrice: 2000, allocations: { create: [{ locationId: seed.location.id, quantity: 7 }] } } });
    const repository = new PrismaInventoryReceiptRepository(prisma);

    await finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository);

    expect(await prisma.inventoryLedger.count()).toBe(2);
    expect(await prisma.lot.count()).toBe(2);
    expect(await prisma.stockByLocation.aggregate({ _sum: { qtyOnHand: true } })).toMatchObject({ _sum: { qtyOnHand: 17 } });
  });

  it("retry phiếu đã đóng trả kết quả cũ và không tạo ledger trùng", async () => {
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
    const seed = await seedReceipt(expiry);
    const repository = new PrismaInventoryReceiptRepository(prisma);
    await finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository);

    const replay = await finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository);

    expect(replay).toMatchObject({ status: "CONFIRMED", replayed: true, ledgerIds: [expect.any(String)] });
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect(await prisma.stockByLocation.findFirstOrThrow()).toMatchObject({ qtyOnHand: 10 });
  });

  it("rollback toàn bộ nếu hạn dùng không hợp lệ", async () => {
    const expired = new Date(); expired.setDate(expired.getDate() - 1);
    const seed = await seedReceipt(expired);
    const repository = new PrismaInventoryReceiptRepository(prisma);

    await expect(finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: seed.receipt.id } })).toMatchObject({ status: "DRAFT" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.lot.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("rollback cả detail trước đó nếu detail sau trong cùng phiếu không hợp lệ", async () => {
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
    const seed = await seedReceipt(expiry);
    const invalidExpiry = new Date(); invalidExpiry.setDate(invalidExpiry.getDate() - 1);
    await prisma.inventoryReceiptLine.create({ data: { receiptId: seed.receipt.id, medicineId: seed.medicine.id, lotNumber: `LOT-INVALID-${randomUUID()}`, expiredDate: invalidExpiry, quantity: 4, purchasePrice: 1000 } });
    const repository = new PrismaInventoryReceiptRepository(prisma);

    await expect(finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CONFIRM", repository)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: seed.receipt.id } })).toMatchObject({ status: "DRAFT" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.lot.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("đóng phiếu không ghi nhận nhập kho và khóa phiếu", async () => {
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
    const seed = await seedReceipt(expiry);
    const repository = new PrismaInventoryReceiptRepository(prisma);

    const result = await finalizeInventoryReceipt(seed.receipt.id, seed.doctor.id, "CLOSE", repository);

    expect(result).toMatchObject({ status: "CLOSED", replayed: false, ledgerIds: [] });
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: seed.receipt.id } })).toMatchObject({ status: "CLOSED" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.lot.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
    expect(await prisma.auditEvent.findFirst({ where: { action: "INVENTORY_RECEIPT_CLOSED", objectId: seed.receipt.id } })).toMatchObject({ actorId: seed.doctor.id });
  });
});
