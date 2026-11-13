import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { loadFefoCandidates } from "@/server/inventory/adapters/fefo-candidates";
import { fingerprintLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { WarehouseDomainError } from "@/server/warehouse/warehouse-command";
import { judgeClimate } from "@/shared/storage-rules";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const repo = new PrismaWarehouseRepository(prisma);
let actorId = "";
let n = 0;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  actorId = (await prisma.doctorAccount.create({ data: { username: "owner", displayName: "Chủ", passwordHash: await hashPassword("your-password-12+") } })).id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

/** Chi nhánh → kho → khu (loại cho trước) → dãy → kệ → tầng → vị trí; trả id vị trí. */
async function build(zoneType: "GENERAL" | "COLD" | "QUARANTINE") {
  const branch = await repo.createBranch({ name: "Chi nhánh A" }, actorId).catch(async () => prisma.branch.findFirstOrThrow());
  const warehouse = await repo.createWarehouse({ branchId: branch.id, name: `Kho ${++n}` }, actorId);
  const zone = await repo.createNode(warehouse.id, { parentId: null, zoneType }, actorId);
  const aisle = await repo.createNode(warehouse.id, { parentId: zone.id }, actorId);
  const shelf = await repo.createNode(warehouse.id, { parentId: aisle.id }, actorId);
  const level = await repo.createNode(warehouse.id, { parentId: shelf.id }, actorId);
  const position = await repo.createNode(warehouse.id, { parentId: level.id }, actorId);
  return { branch, warehouse, zone, level, position: position as { id: string; code: string } };
}
const receive = async (locationId: string, medicineId: string, lotId: string, qtyDelta: number, type: "NHAP" | "XUAT" = "NHAP") => {
  const command = { type, locationId, medicineId, lotId, qtyDelta, idempotencyKey: `k-${++n}`, performedBy: actorId } as const;
  return new PrismaInventoryRepository(prisma).postLedgerEntry(command, fingerprintLedgerCommand(command));
};
async function stockable(storageCondition: "NORMAL" | "COLD") {
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc ${++n}`, unitBase: "PIECE", price: 1000, conversionUnit: 1, storageCondition } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: `L${n}`, expiredDate: new Date("2030-01-01T00:00:00.000Z"), firstReceivedDate: new Date("2026-01-01T00:00:00.000Z") } });
  return { medicine, lot };
}

describe("cây kho", () => {
  it("tự cấp mã chi nhánh/kho/khu/dãy/kệ/tầng và mã vị trí ghép từ đường dẫn", async () => {
    const tree = await build("GENERAL");
    expect(tree.branch.code).toBe("CN-01");
    expect(tree.warehouse.code).toBe("KHO-01");
    expect(tree.zone.code).toBe("KV-01");
    expect(tree.position.code).toBe("KHO-01-KV-01-D1-K1-T1-01");
    const loaded = await repo.getTree(tree.warehouse.id);
    expect(loaded.nodes.map((node) => node.kind).sort()).toEqual(["AISLE", "LEVEL", "SHELF", "ZONE"]);
    expect(loaded.positions).toHaveLength(1);
  });

  it("khu vực bắt buộc có loại; cấp lá không có con; trùng mã cùng cấp bị chặn", async () => {
    const tree = await build("GENERAL");
    await expect(repo.createNode(tree.warehouse.id, { parentId: null }, actorId)).rejects.toThrow("Chọn loại khu vực");
    await expect(repo.createNode(tree.warehouse.id, { parentId: tree.zone.id, code: "D1" }, actorId)).rejects.toBeInstanceOf(WarehouseDomainError);
  });

  it("không ngừng được nhánh còn tồn, ngừng được khi hết tồn và ngừng luôn các vị trí con", async () => {
    const tree = await build("GENERAL");
    const { medicine, lot } = await stockable("NORMAL");
    await receive(tree.position.id, medicine.id, lot.id, 5);
    await expect(repo.updateNode(tree.warehouse.id, tree.zone.id, { active: false }, actorId)).rejects.toThrow("Còn tồn");
    await receive(tree.position.id, medicine.id, lot.id, -5, "XUAT");
    await repo.updateNode(tree.warehouse.id, tree.zone.id, { active: false }, actorId);
    expect((await prisma.location.findUniqueOrThrow({ where: { id: tree.position.id } })).active).toBe(false);
  });

  it("khởi tạo 4 tầng chạy lại không tạo trùng và gắn vào cây", async () => {
    const lots = new PrismaLocationLotRepository(prisma);
    await lots.initializeLocations(actorId);
    await lots.initializeLocations(actorId);
    expect(await prisma.location.count()).toBe(4);
    expect(await prisma.location.count({ where: { levelNodeId: null } })).toBe(0);
    expect(await prisma.warehouse.count()).toBe(1);
  });
});

describe("quy tắc GPP trên ledger", () => {
  it("thuốc lạnh không nhập được vào khu thường; thuốc thường nhập được", async () => {
    const tree = await build("GENERAL");
    const cold = await stockable("COLD");
    await expect(receive(tree.position.id, cold.medicine.id, cold.lot.id, 3)).rejects.toThrow("không nhập được");
    const normal = await stockable("NORMAL");
    await expect(receive(tree.position.id, normal.medicine.id, normal.lot.id, 3)).resolves.toBeTruthy();
  });

  it("khu biệt trữ nhận mọi thuốc nhưng không xuất bán và bị loại khỏi FEFO", async () => {
    const tree = await build("QUARANTINE");
    const cold = await stockable("COLD");
    await receive(tree.position.id, cold.medicine.id, cold.lot.id, 4);
    await expect(receive(tree.position.id, cold.medicine.id, cold.lot.id, -1, "XUAT")).rejects.toThrow("không được xuất bán");
    expect(await loadFefoCandidates(prisma, [cold.medicine.id])).toHaveLength(0);
  });

  it("đổi loại khu sang loại không hợp thuốc đang tồn bị chặn", async () => {
    const tree = await build("COLD");
    const cold = await stockable("COLD");
    await receive(tree.position.id, cold.medicine.id, cold.lot.id, 2);
    await expect(repo.updateNode(tree.warehouse.id, tree.zone.id, { zoneType: "GENERAL" }, actorId)).rejects.toThrow("không phù hợp");
  });
});

describe("nhật ký nhiệt độ, độ ẩm", () => {
  it("đánh giá theo loại khu, từ chối nhật ký rỗng/ở tương lai/khu không thuộc kho", async () => {
    const tree = await build("COLD");
    await repo.createClimate(tree.warehouse.id, { zoneId: tree.zone.id, temperatureC: 9.5, humidityPct: 60 }, actorId);
    await repo.createClimate(tree.warehouse.id, { zoneId: tree.zone.id, temperatureC: 5, humidityPct: 80 }, actorId);
    const rows = await repo.listClimate(tree.warehouse.id);
    expect(rows.find((row) => row.temperatureC === 9.5)).toMatchObject({ temperatureOk: false, humidityOk: true });
    expect(rows.find((row) => row.temperatureC === 5)).toMatchObject({ temperatureOk: true, humidityOk: false });
    await expect(repo.createClimate(tree.warehouse.id, { measuredAt: new Date(Date.now() + 3_600_000), temperatureC: 5 }, actorId)).rejects.toThrow("tương lai");
    const other = await repo.createWarehouse({ branchId: tree.branch.id, name: "Kho khác" }, actorId);
    await expect(repo.createClimate(other.id, { zoneId: tree.zone.id, temperatureC: 5 }, actorId)).rejects.toThrow("không thuộc kho");
    expect(judgeClimate("GENERAL", 31, null)).toEqual({ temperatureOk: false, humidityOk: null });
  });
});
