import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/domain/password";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { InventoryReceiptInputError, parseInventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { resetTestDatabase } from "./test-database";

const prisma = getPrismaClient();
const repository = new PrismaInventoryReceiptRepository(prisma);
let actorId = "";
let medicineId = "";
let a = "";
let b = "";
const FUTURE = "2035-01-01";
const input = (lines: unknown[], extra: Record<string, unknown> = {}) => parseInventoryReceiptInput({ receiptDate: "2026-11-14", lines, ...extra });
const line = (quantity: number, allocations?: unknown) => ({ medicineId, lotNumber: "L1", expiredDate: FUTURE, quantity, purchasePrice: 1000, ...(allocations === undefined ? {} : { allocations }) });
const draft = (lines: unknown[], extra: Record<string, unknown> = {}) => repository.createDraftReceipt(actorId, input(lines, extra), randomUUID(), randomUUID().replace(/-/g, "").padEnd(64, "0")).then((result) => result.item);

beforeEach(async () => {
  await resetTestDatabase(prisma);
  actorId = (await prisma.doctorAccount.create({ data: { username: "owner", displayName: "Chủ", passwordHash: await hashPassword("your-password-12+") } })).id;
  medicineId = (await prisma.medicine.create({ data: { name: "Thuốc A", unitBase: "PIECE", price: 2000, conversionUnit: 1 } })).id;
  a = (await prisma.location.create({ data: { code: "LOC-A", warehouse: "Kho", storageType: "KE", level: 1 } })).id;
  b = (await prisma.location.create({ data: { code: "LOC-B", warehouse: "Kho", storageType: "KE", level: 2 } })).id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("phiếu nhập chia nhiều vị trí", () => {
  it("một dòng chia hai vị trí: xác nhận ghi hai bút toán đúng vị trí và số lượng", async () => {
    const receipt = await draft([line(10, [{ locationId: a, quantity: 6 }, { locationId: b, quantity: 4 }])]);
    const result = await finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository);
    expect(result.ledgerIds).toHaveLength(2);
    const stock = await prisma.stockByLocation.findMany({ select: { locationId: true, qtyOnHand: true } });
    expect(Object.fromEntries(stock.map((row) => [row.locationId, row.qtyOnHand]))).toEqual({ [a]: 6, [b]: 4 });
    // Xác nhận lặp không ghi thêm.
    expect((await finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository)).replayed).toBe(true);
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  it("nháp lưu được khi chưa chia đủ, nhưng xác nhận bị chặn cho tới khi chia đủ", async () => {
    const receipt = await draft([line(10, [{ locationId: a, quantity: 6 }])]);
    await expect(finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository)).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining("6/10") });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    const noneYet = await draft([{ ...line(5), lotNumber: "L2" }]);
    await expect(finalizeInventoryReceipt(noneYet.id, actorId, "CONFIRM", repository)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await repository.updateDraftReceipt(receipt.id, actorId, input([line(10, [{ locationId: a, quantity: 6 }, { locationId: b, quantity: 4 }])]));
    expect((await finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository)).ledgerIds).toHaveLength(2);
  });

  it("xác nhận thất bại ở dòng sau thì không ghi dòng trước (rollback)", async () => {
    const receipt = await draft([line(4, [{ locationId: a, quantity: 4 }]), { ...line(5, [{ locationId: b, quantity: 3 }]), lotNumber: "L2" }]);
    await expect(finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("kiểm tra đầu vào: tổng phân bổ không vượt dòng, không trùng vị trí; vị trí mặc định đầu phiếu điền sẵn", () => {
    expect(() => input([line(5, [{ locationId: a, quantity: 6 }])])).toThrow(InventoryReceiptInputError);
    expect(() => input([line(5, [{ locationId: a, quantity: 2 }, { locationId: a, quantity: 3 }])])).toThrow("trùng");
    expect(input([line(5)], { locationId: a }).lines[0]!.allocations).toEqual([{ locationId: a, quantity: 5 }]);
    expect(input([line(5)]).lines[0]!.allocations).toEqual([]);
  });

  it("vị trí ngừng hoạt động bị chặn khi lưu nháp", async () => {
    await prisma.location.update({ where: { id: b }, data: { active: false } });
    await expect(draft([line(4, [{ locationId: b, quantity: 4 }])])).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("quy tắc GPP: thuốc lạnh không nhập được vào khu thường khi xác nhận", async () => {
    const warehouses = new PrismaWarehouseRepository(prisma);
    const branch = await warehouses.createBranch({ name: "CN" }, actorId);
    const warehouse = await warehouses.createWarehouse({ branchId: branch.id, name: "Kho GPP" }, actorId);
    const zone = await warehouses.createNode(warehouse.id, { parentId: null, zoneType: "GENERAL" }, actorId);
    const aisle = await warehouses.createNode(warehouse.id, { parentId: zone.id }, actorId);
    const shelf = await warehouses.createNode(warehouse.id, { parentId: aisle.id }, actorId);
    const level = await warehouses.createNode(warehouse.id, { parentId: shelf.id }, actorId);
    const position = await warehouses.createNode(warehouse.id, { parentId: level.id }, actorId);
    await prisma.medicine.update({ where: { id: medicineId }, data: { storageCondition: "COLD" } });
    const receipt = await draft([line(3, [{ locationId: position.id, quantity: 3 }])]);
    await expect(finalizeInventoryReceipt(receipt.id, actorId, "CONFIRM", repository)).rejects.toMatchObject({ message: expect.stringContaining("không nhập được") });
  });
});
