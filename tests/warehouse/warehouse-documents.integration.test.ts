import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createTransfer } from "@/app/api/inventory/transfers/route";
import { POST as confirmTransfer } from "@/app/api/inventory/transfers/[id]/confirm/route";
import { POST as createDispatch } from "@/app/api/inventory/dispatch/route";
import { POST as confirmDispatch } from "@/app/api/inventory/dispatch/[id]/confirm/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { loadLocationOptions } from "@/server/inventory/adapters/location-options";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { locationLabel, locationSelectOptions } from "@/shared/location-option";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const repo = new PrismaWarehouseRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let actorId = "";
const request = (url: string, body: unknown) => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "owner", displayName: "Chủ", passwordHash: await hashPassword("your-password-12+") } });
  actorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

/** Một kho có hai khu (loại cho trước), mỗi khu một vị trí; trả id vị trí theo loại. */
async function warehouseWith(types: Array<"GENERAL" | "COLD" | "QUARANTINE">) {
  const branch = await repo.createBranch({ name: "Chi nhánh A" }, actorId);
  const warehouse = await repo.createWarehouse({ branchId: branch.id, name: "Kho A" }, actorId);
  const positions: Record<string, string> = {};
  for (const type of types) {
    const zone = await repo.createNode(warehouse.id, { parentId: null, zoneType: type }, actorId);
    const aisle = await repo.createNode(warehouse.id, { parentId: zone.id }, actorId);
    const shelf = await repo.createNode(warehouse.id, { parentId: aisle.id }, actorId);
    const level = await repo.createNode(warehouse.id, { parentId: shelf.id }, actorId);
    positions[type] = (await repo.createNode(warehouse.id, { parentId: level.id }, actorId)).id;
  }
  return positions;
}
async function stock(locationId: string, storageCondition: "NORMAL" | "COLD", qty: number) {
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc ${Math.random()}`, unitBase: "PIECE", storageCondition } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "L1", expiredDate: new Date("2035-01-01") } });
  await prisma.stockByLocation.create({ data: { locationId, medicineId: medicine.id, lotId: lot.id, qtyOnHand: qty } });
  return { medicineId: medicine.id, lotId: lot.id };
}

describe("phiếu kho theo vị trí mới", () => {
  it("chuyển kho: thuốc lạnh không xác nhận được vào khu thường, sang khu biệt trữ thì được", async () => {
    const pos = await warehouseWith(["COLD", "GENERAL", "QUARANTINE"]);
    const item = await stock(pos.COLD, "COLD", 10);
    const make = async (destination: string) => ((await (await createTransfer(request("http://localhost/api/inventory/transfers", { reason: "Chuyển", lines: [{ sourceLocationId: pos.COLD, destinationLocationId: destination, ...item, quantity: 2 }] }))).json()) as { item: { id: string } }).item.id;
    const blocked = await confirmTransfer(request("http://localhost/x", { idempotencyKey: "tr-1" }), params(await make(pos.GENERAL)));
    expect(blocked.status).toBe(400);
    expect(JSON.stringify(await blocked.json())).toContain("không nhập được");
    expect((await confirmTransfer(request("http://localhost/x", { idempotencyKey: "tr-2" }), params(await make(pos.QUARANTINE)))).status).toBe(201);
  });

  it("xuất hủy từ khu biệt trữ được phép (đúng mục đích của khu), còn bán XUAT thì bị chặn ở ledger", async () => {
    const pos = await warehouseWith(["QUARANTINE"]);
    const item = await stock(pos.QUARANTINE, "NORMAL", 5);
    const created = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "HUY", reason: "Hủy hàng biệt trữ", lines: [{ locationId: pos.QUARANTINE, ...item, quantity: 1 }] }));
    const id = ((await created.json()) as { item: { id: string } }).item.id;
    expect((await confirmDispatch(request("http://localhost/x", { idempotencyKey: "dp-1" }), params(id))).status).toBe(201);
  });

  it("ô chọn vị trí gom theo chi nhánh › kho và ghi loại khu", async () => {
    await warehouseWith(["GENERAL", "COLD"]);
    const options = await loadLocationOptions(prisma);
    expect(options).toHaveLength(2);
    expect(options.map((option) => locationLabel(option)).sort()).toEqual(["KHO-01-KV-01-D1-K1-T1-01 · Khu thường", "KHO-01-KV-02-D1-K1-T1-01 · Khu lạnh"]);
    expect(locationSelectOptions(options).map((group) => group.label)).toEqual(["Chi nhánh A › Kho A"]);
    expect(locationSelectOptions(options)[0]!.options).toHaveLength(2);
  });
});
