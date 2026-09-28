import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/inventory/adjustments/route";
import { GET as getStockCard } from "@/app/api/inventory/stock/card/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctor: { id: string; username: string; displayName: string };
let first: { locationId: string; medicineId: string; lotId: string; qtyOnHand: number };
let second: { locationId: string; medicineId: string; lotId: string; qtyOnHand: number };

async function seed() {
  doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ kiểm kê", passwordHash: "hash" } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 1 } });
  const secondLocation = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 2 } });
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc kiểm kê ${randomUUID()}`, unitBase: "PIECE" } });
  const firstLot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-FIRST", expiredDate: new Date("2030-01-01") } });
  const secondLot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-SECOND", expiredDate: new Date("2031-01-01") } });
  const firstStock = await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: firstLot.id, qtyOnHand: 10 } });
  const secondStock = await prisma.stockByLocation.create({ data: { locationId: secondLocation.id, medicineId: medicine.id, lotId: secondLot.id, qtyOnHand: 4 } });
  first = { locationId: location.id, medicineId: medicine.id, lotId: firstLot.id, qtyOnHand: firstStock.qtyOnHand };
  second = { locationId: secondLocation.id, medicineId: medicine.id, lotId: secondLot.id, qtyOnHand: secondStock.qtyOnHand };
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    action: "PREVIEW",
    idempotencyKey: randomUUID(),
    reason: "Kiểm kê cuối tháng",
    items: [
      { ...first, actualQty: 7 },
      { ...second, actualQty: 4 },
    ],
    ...overrides,
  };
}

function stockWhere(stock: { locationId: string; medicineId: string; lotId: string }) {
  return { locationId_medicineId_lotId: { locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId } };
}

async function post(body: unknown) {
  return POST(new Request("http://localhost/api/inventory/adjustments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

beforeEach(async () => { await resetTestDatabase(prisma); await seed(); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("POST /api/inventory/adjustments", () => {
  it("yêu cầu session và từ chối số âm, số thập phân hoặc lý do rỗng", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await post(payload())).status).toBe(401);
    expect((await post(payload({ reason: "" }))).status).toBe(400);
    expect((await post(null)).status).toBe(400);
    expect((await post(payload({ items: [{ ...first, actualQty: -1 }] }))).status).toBe(400);
    expect((await post(payload({ items: [{ ...first, actualQty: 1.5 }] }))).status).toBe(400);
  });

  it("preview trả tồn hệ thống, thực tế và delta signed; delta 0 không cần adjustment", async () => {
    const response = await post(payload());
    const body = await response.json() as { action: string; items: Array<{ systemQty: number; actualQty: number; delta: number; needsAdjustment: boolean }> };
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ action: "PREVIEW" });
    expect(body.items).toEqual([
      expect.objectContaining({ systemQty: 10, actualQty: 7, delta: -3, needsAdjustment: true }),
      expect.objectContaining({ systemQty: 4, actualQty: 4, delta: 0, needsAdjustment: false }),
    ]);
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("confirm nhiều dòng atomically, ghi DIEU_CHINH append-only, lưu reason và actor", async () => {
    const key = randomUUID();
    const response = await post({ ...payload({ idempotencyKey: key, action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }, { ...second, actualQty: 8, expectedQtyOnHand: 4 }] });
    expect(response.status).toBe(201);
    expect(await prisma.inventoryLedger.count()).toBe(2);
    expect(await prisma.inventoryLedger.findMany({ orderBy: { qtyDelta: "asc" } })).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "DIEU_CHINH", qtyDelta: -3, reason: "Kiểm kê cuối tháng", performedBy: doctor.id }),
      expect.objectContaining({ type: "DIEU_CHINH", qtyDelta: 4, reason: "Kiểm kê cuối tháng", performedBy: doctor.id }),
    ]));
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(first) })).toMatchObject({ qtyOnHand: 7 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(second) })).toMatchObject({ qtyOnHand: 8 });
    expect(await prisma.auditEvent.findMany({ where: { action: "INVENTORY_ADJUSTMENT_CONFIRMED", actorId: doctor.id } })).toEqual([expect.objectContaining({ objectType: "InventoryAdjustmentRequest", objectId: expect.any(String), metadata: expect.objectContaining({ reason: "Kiểm kê cuối tháng", lineCount: 2 }) })]);
  });

  it("không tạo ledger cho dòng delta 0 và retry adjustment có delta không tạo bản ghi trùng", async () => {
    const key = randomUUID();
    const command = { ...payload({ idempotencyKey: key, action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }, { ...second, actualQty: 4, expectedQtyOnHand: 4 }] };
    const firstResponse = await post(command);
    const replay = await post(command);
    expect(firstResponse.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect(await prisma.inventoryLedger.findFirstOrThrow()).toMatchObject({ type: "DIEU_CHINH", qtyDelta: -3 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(first) })).toMatchObject({ qtyOnHand: 7 });
    expect(await prisma.inventoryAdjustmentRequest.count()).toBe(1);
    expect((await replay.json()) as { replayed: boolean }).toMatchObject({ replayed: true });
  });

  it("hai request đồng thời cùng key chỉ tạo một adjustment và một ledger", async () => {
    const command = { ...payload({ idempotencyKey: randomUUID(), action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }] };
    const responses = await Promise.all([post(command), post(command)]);
    const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{ replayed?: boolean }>));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(bodies.map((body) => body.replayed).sort()).toEqual([false, true]);
    expect(await prisma.inventoryAdjustmentRequest.count()).toBe(1);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(first) })).toMatchObject({ qtyOnHand: 7 });
  });

  it("trả conflict khi cùng key khác payload", async () => {
    const key = randomUUID();
    const command = { ...payload({ idempotencyKey: key, action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }] };
    expect((await post(command)).status).toBe(201);
    const conflict = await post({ ...command, items: [{ ...first, actualQty: 6, expectedQtyOnHand: 10 }] });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "IDEMPOTENCY_CONFLICT" } });
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("chặn stale stock sau preview và không ghi một phần", async () => {
    const previewResponse = await post(payload({ items: [{ ...first, actualQty: 7 }, { ...second, actualQty: 8 }] }));
    const preview = await previewResponse.json() as { items: Array<{ locationId: string; medicineId: string; lotId: string; actualQty: number; systemQty: number }> };
    await prisma.stockByLocation.update({ where: stockWhere(first), data: { qtyOnHand: 9 } });
    const confirm = await post({ action: "CONFIRM", idempotencyKey: randomUUID(), reason: "Kiểm kê cuối tháng", items: preview.items.map((item) => ({ ...item, expectedQtyOnHand: item.systemQty })) });
    expect(confirm.status).toBe(409);
    expect(await confirm.json()).toMatchObject({ error: { code: "STALE_STOCK" } });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(first) })).toMatchObject({ qtyOnHand: 9 });
  });

  it("từ chối confirm khi vị trí hoặc thuốc bị ngừng sử dụng sau preview", async () => {
    await prisma.medicine.update({ where: { id: first.medicineId }, data: { active: false } });
    const command = { ...payload({ action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }] };
    const confirm = await post(command);
    expect(confirm.status).toBe(409);
    expect(await confirm.json()).toMatchObject({ error: { code: "INACTIVE_REFERENCE" } });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(first) })).toMatchObject({ qtyOnHand: 10 });
  });

  it("thẻ kho hiển thị Điều chỉnh (+/-), delta có dấu, lý do và tên người thực hiện", async () => {
    const command = { ...payload({ action: "CONFIRM" }), items: [{ ...first, actualQty: 7, expectedQtyOnHand: 10 }] };
    expect((await post(command)).status).toBe(201);
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${first.medicineId}`));
    const body = await response.json() as { items: Array<{ type: string; qtyDelta: number; reason: string; performedBy: string }> };
    expect(body.items).toEqual([expect.objectContaining({ type: "DIEU_CHINH", qtyDelta: -3, reason: "Kiểm kê cuối tháng", performedBy: doctor.displayName })]);
  });
});
