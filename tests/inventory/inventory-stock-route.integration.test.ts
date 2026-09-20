import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listStock } from "@/app/api/inventory/stock/route";
import { GET as getStockCard } from "@/app/api/inventory/stock/card/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let target: { medicineId: string; lotId: string; locationId: string; stockId: string };
let inactiveTarget: { medicineId: string; lotId: string; locationId: string };
let otherLocationId = "";
let testDoctor: { id: string; displayName: string };

async function seed() {
  const doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ test", passwordHash: "hash" } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", shelfCode: "A", level: 1, storageType: "KE", active: true } });
  const otherLocation = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho phụ", shelfCode: "B", level: 2, storageType: "KE", active: false } });
  const medicine = await prisma.medicine.create({ data: { name: `Paracetamol ${randomUUID()}`, unitBase: "BOX", active: true } });
  const inactiveMedicine = await prisma.medicine.create({ data: { name: `Thuốc ngừng dùng ${randomUUID()}`, unitBase: "PIECE", active: false } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-TARGET", expiredDate: new Date("2030-01-01") } });
  const inactiveLot = await prisma.lot.create({ data: { medicineId: inactiveMedicine.id, lotNumber: "LOT-INACTIVE", expiredDate: new Date("2031-01-01") } });
  const stock = await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: 0 } });
  await prisma.stockByLocation.create({ data: { locationId: otherLocation.id, medicineId: inactiveMedicine.id, lotId: inactiveLot.id, qtyOnHand: 3 } });
  await prisma.inventoryLedger.create({ data: { type: "NHAP", locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyDelta: 5, idempotencyKey: `target-${randomUUID()}`, requestHash: "a".repeat(64), performedBy: "Bác sĩ test", performedAt: new Date("2026-09-20T08:00:00Z") } });
  await prisma.inventoryLedger.create({ data: { type: "XUAT", locationId: otherLocation.id, medicineId: inactiveMedicine.id, lotId: inactiveLot.id, qtyDelta: -2, idempotencyKey: `other-${randomUUID()}`, requestHash: "b".repeat(64), performedBy: "Người khác", performedAt: new Date("2026-09-20T09:00:00Z") } });
  target = { medicineId: medicine.id, lotId: lot.id, locationId: location.id, stockId: stock.id };
  inactiveTarget = { medicineId: inactiveMedicine.id, lotId: inactiveLot.id, locationId: otherLocation.id };
  otherLocationId = otherLocation.id;
  testDoctor = { id: doctor.id, displayName: doctor.displayName };
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

beforeEach(async () => { await resetTestDatabase(prisma); mockedDoctor.mockReset(); await seed(); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Inventory stock read API", () => {
  it("yêu cầu auth cho danh sách và thẻ kho", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await listStock(new Request("http://localhost/api/inventory/stock"))).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getStockCard(new Request("http://localhost/api/inventory/stock/card"))).status).toBe(401);
  });

  it("trả 400 cho query sai và không truy vấn mutation", async () => {
    const before = await prisma.inventoryLedger.count();
    const response = await listStock(new Request("http://localhost/api/inventory/stock?page=0&pageSize=10"));
    expect(response.status).toBe(400);
    expect(await prisma.inventoryLedger.count()).toBe(before);
    const cardResponse = await getStockCard(new Request("http://localhost/api/inventory/stock/card?medicineId=bad&lotId=bad&locationId=bad"));
    expect(cardResponse.status).toBe(400);
  });

  it("liệt kê cả tồn bằng 0, phân trang server và trạng thái inactive", async () => {
    const response = await listStock(new Request("http://localhost/api/inventory/stock?page=1&pageSize=1"));
    const body = await response.json() as { items: Array<{ qtyOnHand: number; status: { medicineActive: boolean; locationActive: boolean } }>; page: number; pageSize: number; total: number; totalPages: number };
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    const allItems = (await (await listStock(new Request("http://localhost/api/inventory/stock?page=1&pageSize=10"))).json()) as typeof body;
    expect(allItems.items).toEqual(expect.arrayContaining([expect.objectContaining({ qtyOnHand: 0 }), expect.objectContaining({ status: { medicineActive: false, locationActive: false } })]));
    const pageTwo = await listStock(new Request("http://localhost/api/inventory/stock?page=2&pageSize=1"));
    expect((await pageTwo.json()).items).toHaveLength(1);
    for (const search of ["LOT-TARGET", "Paracetamol", "Kho chính"]) {
      const searchResponse = await listStock(new Request(`http://localhost/api/inventory/stock?search=${encodeURIComponent(search)}`));
      expect((await searchResponse.json()).items).toHaveLength(1);
    }
    const levelResponse = await listStock(new Request("http://localhost/api/inventory/stock?search=1"));
    expect((await levelResponse.json()).items.some((item: { location: { level: number } }) => item.location.level === 1)).toBe(true);
    const emptyResponse = await listStock(new Request("http://localhost/api/inventory/stock?search=does-not-exist"));
    expect(await emptyResponse.json()).toMatchObject({ items: [], total: 0, totalPages: 1 });
  });

  it("tổng hợp tồn theo sản phẩm qua nhiều vị trí và không phụ thuộc hạn dùng", async () => {
    const secondLot = await prisma.lot.create({ data: { medicineId: target.medicineId, lotNumber: "LOT-SECOND", expiredDate: new Date("2032-01-01") } });
    await prisma.stockByLocation.create({ data: { locationId: otherLocationId, medicineId: target.medicineId, lotId: secondLot.id, qtyOnHand: 7 } });

    const response = await listStock(new Request("http://localhost/api/inventory/stock?view=product&pageSize=100"));
    const body = await response.json() as { view: string; items: Array<{ medicineId: string; qtyOnHand: number; scope: string }>; total: number };
    expect(response.status).toBe(200);
    expect(body.view).toBe("product");
    expect(body.items).toEqual(expect.arrayContaining([expect.objectContaining({ medicineId: target.medicineId, qtyOnHand: 7, scope: "product" })]));
    expect(body.total).toBe(2);
  });

  it("lọc tồn theo vị trí và trả chi tiết lô, hạn dùng", async () => {
    const response = await listStock(new Request(`http://localhost/api/inventory/stock?view=location&locationId=${target.locationId}`));
    const body = await response.json() as { view: string; items: Array<{ locationId: string; lot: { lotNumber: string; expiredDate: string } }>; total: number };
    expect(response.status).toBe(200);
    expect(body.view).toBe("location");
    expect(body.total).toBe(1);
    expect(body.items).toEqual([expect.objectContaining({ locationId: target.locationId, lot: expect.objectContaining({ lotNumber: "LOT-TARGET", expiredDate: expect.any(String) }) })]);
  });

  it("thẻ kho chỉ trả ledger của đúng thuốc, lô và vị trí", async () => {
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${target.medicineId}&lotId=${target.lotId}&locationId=${target.locationId}`));
    const body = await response.json() as { stock: { id: string; qtyOnHand: number }; items: Array<{ locationId: string; medicineId: string; lotId: string }>; total: number; totalPages: number };
    expect(response.status).toBe(200);
    expect(body.stock).toMatchObject({ id: target.stockId, qtyOnHand: 0 });
    expect(body).toMatchObject({ total: 1, totalPages: 1 });
    expect(body.items).toEqual([expect.objectContaining({ locationId: target.locationId, medicineId: target.medicineId, lotId: target.lotId, type: "NHAP", qtyDelta: 5, performedBy: "Bác sĩ test", id: expect.any(String), performedAt: expect.any(String) })]);
    expect(otherLocationId).not.toBe(target.locationId);
  });

  it("thẻ kho theo sản phẩm cộng gộp ledger và hiển thị tên người thực hiện", async () => {
    await prisma.inventoryLedger.create({ data: { type: "XUAT", locationId: target.locationId, medicineId: target.medicineId, lotId: target.lotId, qtyDelta: -1, idempotencyKey: `target-product-card-${randomUUID()}`, requestHash: "d".repeat(64), performedBy: testDoctor.id, performedAt: new Date("2026-09-20T10:00:00Z") } });
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${target.medicineId}&pageSize=100`));
    const body = await response.json() as { scope: string; stock: { scope: string; medicineId: string; qtyOnHand: number }; items: Array<{ type: string; qtyDelta: number; performedBy: string }> };
    expect(response.status).toBe(200);
    expect(body.scope).toBe("product");
    expect(body.stock).toMatchObject({ scope: "product", medicineId: target.medicineId, qtyOnHand: 0 });
    expect(body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "NHAP", qtyDelta: 5, performedBy: "Bác sĩ test" }),
      expect.objectContaining({ type: "XUAT", qtyDelta: -1, performedBy: testDoctor.displayName }),
    ]));
  });

  it("trả 404 khi bộ ba tồn kho không tồn tại", async () => {
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${target.medicineId}&lotId=${target.lotId}&locationId=${otherLocationId}`));
    expect(response.status).toBe(404);
  });

  it("vẫn xem được thẻ kho của thuốc và vị trí inactive", async () => {
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${inactiveTarget.medicineId}&lotId=${inactiveTarget.lotId}&locationId=${inactiveTarget.locationId}`));
    const body = await response.json() as { stock: { status: { medicineActive: boolean; locationActive: boolean } }; items: Array<{ qtyDelta: number }> };
    expect(response.status).toBe(200);
    expect(body.stock.status).toEqual({ medicineActive: false, locationActive: false });
    expect(body.items).toEqual([expect.objectContaining({ qtyDelta: -2, type: "XUAT" })]);
  });

  it("phân trang thẻ kho theo page và pageSize", async () => {
    await prisma.inventoryLedger.create({ data: { type: "NHAP", locationId: target.locationId, medicineId: target.medicineId, lotId: target.lotId, qtyDelta: 2, idempotencyKey: `target-page-2-${randomUUID()}`, requestHash: "c".repeat(64), performedBy: "Bác sĩ test", performedAt: new Date("2026-09-19T08:00:00Z") } });
    const response = await getStockCard(new Request(`http://localhost/api/inventory/stock/card?medicineId=${target.medicineId}&lotId=${target.lotId}&locationId=${target.locationId}&page=2&pageSize=1`));
    const body = await response.json() as { items: Array<{ qtyDelta: number }>; page: number; pageSize: number; total: number; totalPages: number };
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
    expect(body.items).toEqual([expect.objectContaining({ qtyDelta: 2, type: "NHAP" })]);
  });
});
