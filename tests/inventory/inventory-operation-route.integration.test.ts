import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getOperations, POST } from "@/app/api/inventory/operations/route";
import { GET as getStockCard } from "@/app/api/inventory/stock/card/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctor: { id: string; username: string; displayName: string };
let source: { locationId: string; medicineId: string; lotId: string };
let destination: { locationId: string; medicineId: string; lotId: string };

async function seed() {
  doctor = await prisma.doctorAccount.create({ data: { username: "doctor-" + randomUUID(), displayName: "Bác sĩ xử lý kho", passwordHash: "hash" } });
  const [sourceLocation, destinationLocation] = await Promise.all([
    prisma.location.create({ data: { code: "LOC-" + randomUUID(), warehouse: "Kho chính", storageType: "KE", level: 1 } }),
    prisma.location.create({ data: { code: "LOC-" + randomUUID(), warehouse: "Kho chính", storageType: "KE", level: 2 } }),
  ]);
  const medicine = await prisma.medicine.create({ data: { name: "Thuốc xử lý " + randomUUID(), unitBase: "PIECE" } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-OPERATIONS", expiredDate: new Date("2035-01-01") } });
  await prisma.stockByLocation.create({ data: { locationId: sourceLocation.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: 10 } });
  source = { locationId: sourceLocation.id, medicineId: medicine.id, lotId: lot.id };
  destination = { locationId: destinationLocation.id, medicineId: medicine.id, lotId: lot.id };
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

async function post(body: unknown) {
  return POST(new Request("http://localhost/api/inventory/operations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

function command(action: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN", overrides: Record<string, unknown> = {}) {
  const base = action === "TRANSFER"
    ? { action, source, destination, quantity: 3 }
    : { action, source, quantity: 3 };
  return { ...base, idempotencyKey: randomUUID(), reason: "Xử lý kho theo biên bản", ...overrides };
}

function stockWhere(ref: { locationId: string; medicineId: string; lotId: string }) {
  return { locationId_medicineId_lotId: ref };
}

beforeEach(async () => { await resetTestDatabase(prisma); await seed(); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("POST /api/inventory/operations", () => {
  it("chuyển vị trí ghi cặp ledger cùng operation và giữ tổng tồn", async () => {
    const response = await post(command("TRANSFER", { quantity: 4 }));
    expect(response.status).toBe(201);
    const body = await response.json() as { operation: { id: string }; ledgers: Array<{ type: string; operationId: string; qtyDelta: number }> };
    expect(body.ledgers).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "CHUYEN_VI_TRI", operationId: body.operation.id, qtyDelta: -4 }),
      expect.objectContaining({ type: "CHUYEN_VI_TRI", operationId: body.operation.id, qtyDelta: 4 }),
    ]));
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 6 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(destination) })).toMatchObject({ qtyOnHand: 4 });
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  it("hủy và trả nhà cung cấp đều ghi delta âm, lý do và actor", async () => {
    expect((await post(command("DISPOSE", { quantity: 2, reason: "Hủy thuốc hết hạn" }))).status).toBe(201);
    expect((await post(command("SUPPLIER_RETURN", { quantity: 3, reason: "Trả theo biên bản nhà cung cấp" }))).status).toBe(201);
    expect(await prisma.inventoryLedger.findMany({ orderBy: { performedAt: "asc" } })).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "HUY", qtyDelta: -2, operationId: expect.any(String), performedBy: doctor.id, reason: "Hủy thuốc hết hạn" }),
      expect.objectContaining({ type: "TRA_NHA_CUNG_CAP", qtyDelta: -3, operationId: expect.any(String), performedBy: doctor.id, reason: "Trả theo biên bản nhà cung cấp" }),
    ]));
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 5 });
  });

  it("từ chối nguồn thiếu, vị trí đích trùng hoặc inactive và lý do rỗng", async () => {
    expect((await post(command("DISPOSE", { quantity: 11 }))).status).toBe(409);
    expect((await post(command("TRANSFER", { destination: source }))).status).toBe(400);
    const inactive = await prisma.location.create({ data: { code: "LOC-" + randomUUID(), warehouse: "Kho chính", storageType: "KE", level: 3, active: false } });
    expect((await post(command("TRANSFER", { destination: { ...destination, locationId: inactive.id } }))).status).toBe(409);
    expect((await post(command("DISPOSE", { reason: "" }))).status).toBe(400);
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("retry cùng key replay và concurrent request không tạo ledger trùng", async () => {
    const input = command("DISPOSE", { idempotencyKey: randomUUID(), quantity: 2 });
    const responses = await Promise.all([post(input), post(input)]);
    const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{ replayed?: boolean }>));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(bodies.map((body) => body.replayed).sort()).toEqual([false, true]);
    expect(await prisma.inventoryOperationRequest.count()).toBe(1);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await post(input)).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("từ chối cùng idempotency key với payload khác", async () => {
    const idempotencyKey = randomUUID();
    expect((await post(command("DISPOSE", { idempotencyKey, quantity: 2 }))).status).toBe(201);
    const conflict = await post(command("DISPOSE", { idempotencyKey, quantity: 3 }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "IDEMPOTENCY_CONFLICT" } });
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("ghi audit event cho operation và GET history serialize actor/date, có auth guard", async () => {
    expect((await post(command("DISPOSE", { quantity: 2 }))).status).toBe(201);
    const history = await getOperations();
    expect(history.status).toBe(200);
    const body = await history.json() as { items: Array<{ createdAt: string; performedByName: string; ledgerCount: number }> };
    expect(body.items[0]).toEqual(expect.objectContaining({ createdAt: expect.any(String), performedByName: doctor.displayName, ledgerCount: 1 }));
    expect(await prisma.auditEvent.findMany({ where: { action: "INVENTORY_DISPOSE_CONFIRMED", actorId: doctor.id } })).toEqual([expect.objectContaining({ objectType: "InventoryOperationRequest", objectId: expect.any(String), metadata: expect.objectContaining({ lineCount: 1 }) })]);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getOperations()).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await post(command("DISPOSE"))).status).toBe(401);
  });

  it("correction reverse toàn bộ operation gốc rồi post payload mới atomically", async () => {
    const original = await post(command("TRANSFER", { quantity: 4 }));
    const originalBody = await original.json() as { operation: { id: string } };
    const correction = await post({ action: "CORRECTION", idempotencyKey: randomUUID(), operationId: originalBody.operation.id, reason: "Sửa nhầm vị trí đích", replacement: { action: "DISPOSE", source, quantity: 2 } });
    expect(correction.status).toBe(201);
    const correctionBody = await correction.json() as { ledgers: Array<{ isReversal: boolean; qtyDelta: number }> };
    expect(correctionBody.ledgers).toHaveLength(3);
    expect(correctionBody.ledgers.filter((ledger) => ledger.isReversal)).toHaveLength(2);
    expect(await prisma.inventoryLedger.count()).toBe(5);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 8 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(destination) })).toMatchObject({ qtyOnHand: 0 });
    const conflict = await post({ action: "CORRECTION", idempotencyKey: randomUUID(), operationId: originalBody.operation.id, reason: "Sửa lần hai", replacement: { action: "DISPOSE", source, quantity: 1 } });
    expect(conflict.status).toBe(409);
    expect(await prisma.inventoryLedger.count()).toBe(5);
  });

  it("correction được phép reverse operation HUY và TRA_NHA_CUNG_CAP", async () => {
    for (const originalAction of ["DISPOSE", "SUPPLIER_RETURN"] as const) {
      await resetTestDatabase(prisma);
      await seed();
      const original = await post(command(originalAction, { quantity: 3 }));
      const originalBody = await original.json() as { operation: { id: string } };
      const replacementAction = originalAction === "DISPOSE" ? "SUPPLIER_RETURN" : "DISPOSE";
      const correction = await post({ action: "CORRECTION", idempotencyKey: randomUUID(), operationId: originalBody.operation.id, reason: "Sửa loại xử lý", replacement: { action: replacementAction, source, quantity: 1 } });
      expect(correction.status).toBe(201);
      const body = await correction.json() as { ledgers: Array<{ type: string; qtyDelta: number; isReversal: boolean }> };
      expect(body.ledgers).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: originalAction === "DISPOSE" ? "HUY" : "TRA_NHA_CUNG_CAP", qtyDelta: 3, isReversal: true }),
        expect.objectContaining({ type: replacementAction === "DISPOSE" ? "HUY" : "TRA_NHA_CUNG_CAP", qtyDelta: -1, isReversal: false }),
      ]));
    }
  });

  it("reverse operation gốc không bị chặn dù vị trí gốc đã ngừng dùng, chỉ replacement mới bị chặn active", async () => {
    const original = await post(command("DISPOSE", { quantity: 3 }));
    const originalBody = await original.json() as { operation: { id: string } };
    await prisma.location.update({ where: { id: source.locationId }, data: { active: false } });
    await prisma.stockByLocation.create({ data: { locationId: destination.locationId, medicineId: destination.medicineId, lotId: destination.lotId, qtyOnHand: 5 } });
    const correction = await post({ action: "CORRECTION", idempotencyKey: randomUUID(), operationId: originalBody.operation.id, reason: "Sửa sai sau khi ngừng vị trí gốc", replacement: { action: "DISPOSE", source: destination, quantity: 1 } });
    expect(correction.status).toBe(201);
    const body = await correction.json() as { ledgers: Array<{ isReversal: boolean; locationId: string; qtyDelta: number }> };
    expect(body.ledgers).toHaveLength(2);
    expect(body.ledgers.find((ledger) => ledger.isReversal)).toMatchObject({ locationId: source.locationId, qtyDelta: 3 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 10 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(destination) })).toMatchObject({ qtyOnHand: 4 });
  });

  it("thẻ kho trả movement transfer âm và vế reversal đúng semantics", async () => {
    const original = await post(command("TRANSFER", { quantity: 4 }));
    const originalBody = await original.json() as { operation: { id: string } };
    await post({ action: "CORRECTION", idempotencyKey: randomUUID(), operationId: originalBody.operation.id, reason: "Sửa transfer", replacement: { action: "DISPOSE", source, quantity: 2 } });
    const response = await getStockCard(new Request("http://localhost/api/inventory/stock/card?medicineId=" + source.medicineId));
    const body = await response.json() as { items: Array<{ type: string; qtyDelta: number; isReversal: boolean }> };
    expect(body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "CHUYEN_VI_TRI", qtyDelta: -4, isReversal: false }),
      expect.objectContaining({ type: "CHUYEN_VI_TRI", qtyDelta: 4, isReversal: true }),
    ]));
  });
});
