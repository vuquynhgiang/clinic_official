import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listCount, POST as createCount } from "@/app/api/inventory/count/route";
import { PATCH as updateCount } from "@/app/api/inventory/count/[id]/route";
import { POST as confirmCount } from "@/app/api/inventory/count/[id]/confirm/route";
import { POST as cancelCount } from "@/app/api/inventory/count/[id]/cancel/route";
import { GET as listTransfer, POST as createTransfer } from "@/app/api/inventory/transfers/route";
import { POST as confirmTransfer } from "@/app/api/inventory/transfers/[id]/confirm/route";
import { POST as voidTransfer } from "@/app/api/inventory/transfers/[id]/void/route";
import { GET as listDispatch, POST as createDispatch } from "@/app/api/inventory/dispatch/route";
import { POST as confirmDispatch } from "@/app/api/inventory/dispatch/[id]/confirm/route";
import { POST as voidDispatch } from "@/app/api/inventory/dispatch/[id]/void/route";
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
  doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ phiếu kho", passwordHash: "hash" } });
  const [sourceLocation, destinationLocation] = await Promise.all([
    prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 1 } }),
    prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 2 } }),
  ]);
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc phiếu ${randomUUID()}`, unitBase: "PIECE" } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-DOC", expiredDate: new Date("2035-01-01") } });
  await prisma.stockByLocation.create({ data: { locationId: sourceLocation.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: 10 } });
  source = { locationId: sourceLocation.id, medicineId: medicine.id, lotId: lot.id };
  destination = { locationId: destinationLocation.id, medicineId: medicine.id, lotId: lot.id };
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

function request(url: string, body: unknown, extraHeaders: Record<string, string> = {}) { return new Request(url, { method: "POST", headers: { "content-type": "application/json", ...extraHeaders }, body: JSON.stringify(body) }); }
function params(id: string) { return { params: Promise.resolve({ id }) }; }
function stockWhere(ref: typeof source) { return { locationId_medicineId_lotId: ref }; }

beforeEach(async () => { await resetTestDatabase(prisma); await seed(); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("phiếu kho persisted", () => {
  it("GET trả mã kế tiếp theo ngày nghiệp vụ cho cả ba loại phiếu và từ chối ngày sai", async () => {
    const query = (route: string, date = "2030-01-02") => new Request(`http://localhost/api/inventory/${route}?page=1&pageSize=20&date=${date}`);
    expect((await listCount(query("count"))).status).toBe(200);
    expect((await (await listCount(query("count"))).json() as { nextCode: string }).nextCode).toBe("KK020130-001");
    expect((await (await listTransfer(query("transfers"))).json() as { nextCode: string }).nextCode).toBe("CK020130-001");
    expect((await (await listDispatch(query("dispatch"))).json() as { nextCode: string }).nextCode).toBe("XK020130-001");
    const invalid = await listCount(query("count", "2030-02-31"));
    expect(invalid.status).toBe(400);
  });

  it("lưu kiểm kê nháp, cho sửa, xác nhận atomic và replay không tạo ledger trùng", async () => {
    const created = await createCount(request("http://localhost/api/inventory/count", { date: "2030-01-02", reason: "Kiểm kê đầu kỳ", lines: [{ ...source, actualQty: 8 }] }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { item: { id: string; countCode: string; status: string } };
    expect(createdBody.item).toMatchObject({ countCode: "KK020130-001", status: "DRAFT" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect((await updateCount(new Request("http://localhost/api/inventory/count", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2030-01-02", reason: "Kiểm kê sửa", lines: [{ ...source, actualQty: 9 }] }) }), params(createdBody.item.id))).status).toBe(200);
    const confirmRequest = request("http://localhost/api/inventory/count/confirm", { idempotencyKey: "count-confirm-1" });
    const confirmed = await confirmCount(confirmRequest, params(createdBody.item.id));
    expect(confirmed.status).toBe(201);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 9 });
    expect((await confirmCount(request("http://localhost/api/inventory/count/confirm", { idempotencyKey: "count-confirm-1" }), params(createdBody.item.id))).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await updateCount(new Request("http://localhost/api/inventory/count", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Không được sửa", lines: [{ ...source, actualQty: 8 }] }) }), params(createdBody.item.id))).status).toBe(409);
  });

  it("từ chối xác nhận kiểm kê stale và không tạo ledger", async () => {
    const created = await createCount(request("http://localhost/api/inventory/count", { reason: "Stale count", lines: [{ ...source, actualQty: 9 }] }));
    const body = await created.json() as { item: { id: string } };
    await prisma.stockByLocation.update({ where: { locationId_medicineId_lotId: source }, data: { qtyOnHand: 11 } });
    const confirmed = await confirmCount(request("http://localhost/api/inventory/count/confirm", { idempotencyKey: "stale-count-confirm" }), params(body.item.id));
    expect(confirmed.status).toBe(409);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 11 });
  });

  it("từ chối xác nhận kiểm kê khi vị trí hoặc thuốc bị ngừng sử dụng sau khi lập phiếu", async () => {
    const created = await createCount(request("http://localhost/api/inventory/count", { reason: "Kiểm kê sau khi ngừng thuốc", lines: [{ ...source, actualQty: 9 }] }));
    const body = await created.json() as { item: { id: string } };
    await prisma.medicine.update({ where: { id: source.medicineId }, data: { active: false } });
    const confirmed = await confirmCount(request("http://localhost/api/inventory/count/confirm", { idempotencyKey: "inactive-medicine-confirm" }), params(body.item.id));
    expect(confirmed.status).toBe(409);
    expect((await confirmed.json()).error.code).toBe("CONFLICT");
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 10 });
  });

  it("hủy phiếu nháp không ghi ledger", async () => {
    const created = await createCount(request("http://localhost/api/inventory/count", { reason: "Kiểm kê hủy", lines: [{ ...source, actualQty: 10 }] }));
    const body = await created.json() as { item: { id: string } };
    expect((await cancelCount(new Request("http://localhost/api/inventory/count/cancel", { method: "POST" }), params(body.item.id))).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect((await prisma.inventoryCountDocument.findUniqueOrThrow({ where: { id: body.item.id } })).status).toBe("CANCELLED");
  });

  it("tạo phiếu đồng thời cùng ngày cấp mã tăng dần không trùng và preview mã kế tiếp", async () => {
    const payload = { date: "2030-01-02", reason: "Kiểm kê đồng thời", lines: [{ ...source, actualQty: 10 }] };
    const responses = await Promise.all(Array.from({ length: 5 }, () => createCount(request("http://localhost/api/inventory/count", payload))));
    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
    const codes = (await prisma.inventoryCountDocument.findMany({ select: { countCode: true } })).map((item) => item.countCode).sort();
    expect(codes).toEqual(["KK020130-001", "KK020130-002", "KK020130-003", "KK020130-004", "KK020130-005"]);
    const list = await listCount(new Request("http://localhost/api/inventory/count?page=1&pageSize=20&date=2030-01-02"));
    expect((await list.json() as { nextCode: string }).nextCode).toBe("KK020130-006");
  });

  it("retry tạo phiếu với cùng key replay đúng nháp, khác payload thì conflict", async () => {
    const payload = { reason: "Retry an toàn", lines: [{ ...source, actualQty: 10 }] };
    const first = await createCount(request("http://localhost/api/inventory/count", payload, { "Idempotency-Key": "count-create-retry-1" }));
    const second = await createCount(request("http://localhost/api/inventory/count", payload, { "Idempotency-Key": "count-create-retry-1" }));
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await prisma.inventoryCountDocument.count()).toBe(1);
    const conflict = await createCount(request("http://localhost/api/inventory/count", { ...payload, reason: "Payload khác" }, { "Idempotency-Key": "count-create-retry-1" }));
    expect(conflict.status).toBe(409);
    expect(await prisma.inventoryCountDocument.count()).toBe(1);
  });

  it("chuyển kho ghi cặp ledger cùng operation và giữ tổng tồn", async () => {
    const created = await createTransfer(request("http://localhost/api/inventory/transfers", { reason: "Chuyển tầng", lines: [{ sourceLocationId: source.locationId, destinationLocationId: destination.locationId, medicineId: source.medicineId, lotId: source.lotId, quantity: 4 }] }));
    const body = await created.json() as { item: { id: string; transferCode: string } };
    expect(body.item.transferCode).toMatch(/^CK\d{6}-001$/);
    const confirmed = await confirmTransfer(request("http://localhost/api/inventory/transfers/confirm", { idempotencyKey: "transfer-confirm-1" }), params(body.item.id));
    expect(confirmed.status).toBe(201);
    const ledgers = await prisma.inventoryLedger.findMany({ orderBy: { qtyDelta: "asc" } });
    expect(ledgers).toHaveLength(2);
    expect(new Set(ledgers.map((ledger) => ledger.operationId)).size).toBe(1);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 6 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(destination) })).toMatchObject({ qtyOnHand: 4 });
    expect((await confirmTransfer(request("http://localhost/api/inventory/transfers/confirm", { idempotencyKey: "transfer-confirm-1" }), params(body.item.id))).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  it("nhiều dòng transfer rollback toàn bộ khi dòng sau thiếu tồn", async () => {
    const secondLocation = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 3 } });
    await prisma.stockByLocation.create({ data: { locationId: secondLocation.id, medicineId: source.medicineId, lotId: source.lotId, qtyOnHand: 2 } });
    const created = await createTransfer(request("http://localhost/api/inventory/transfers", { reason: "Rollback nhiều dòng", lines: [
      { sourceLocationId: source.locationId, destinationLocationId: destination.locationId, medicineId: source.medicineId, lotId: source.lotId, quantity: 1 },
      { sourceLocationId: secondLocation.id, destinationLocationId: destination.locationId, medicineId: source.medicineId, lotId: source.lotId, quantity: 99 },
    ] }));
    const body = await created.json() as { item: { id: string } };
    expect((await confirmTransfer(request("http://localhost/api/inventory/transfers/confirm", { idempotencyKey: "transfer-rollback" }), params(body.item.id))).status).toBe(409);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 10 });
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: { locationId_medicineId_lotId: { locationId: secondLocation.id, medicineId: source.medicineId, lotId: source.lotId } } })).toMatchObject({ qtyOnHand: 2 });
    expect(await prisma.inventoryTransferDocument.findUniqueOrThrow({ where: { id: body.item.id } })).toMatchObject({ status: "DRAFT" });
  });

  it("xuất kho hủy và trả nhà cung cấp dùng đúng movement, thiếu tồn rollback", async () => {
    const created = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "HUY", reason: "Hủy hết hạn", lines: [{ ...source, quantity: 3 }] }));
    const body = await created.json() as { item: { id: string; dispatchCode: string } };
    expect(body.item.dispatchCode).toMatch(/^XK\d{6}-001$/);
    expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "dispatch-confirm-1" }), params(body.item.id))).status).toBe(201);
    expect(await prisma.inventoryLedger.findMany()).toEqual([expect.objectContaining({ type: "HUY", qtyDelta: -3 })]);
    expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "dispatch-confirm-1" }), params(body.item.id))).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("trả nhà cung cấp hợp lệ ghi đúng movement và lưu nhà cung cấp", async () => {
    const created = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierName: "Nhà cung cấp A", reason: "Trả hàng hợp lệ", lines: [{ ...source, quantity: 2 }] }));
    const body = await created.json() as { item: { id: string } };
    expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "supplier-return-confirm" }), params(body.item.id))).status).toBe(201);
    expect(await prisma.inventoryLedger.findMany()).toEqual([expect.objectContaining({ type: "TRA_NHA_CUNG_CAP", qtyDelta: -2 })]);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 8 });
    expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id: body.item.id } })).toMatchObject({ supplierName: "Nhà cung cấp A", status: "CONFIRMED" });
    expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "supplier-return-confirm" }), params(body.item.id))).status).toBe(200);
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("xuất kho thiếu tồn rollback và giữ nháp", async () => {
    const invalid = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierName: "Nhà cung cấp A", reason: "Trả hàng", lines: [{ ...source, quantity: 99 }] }));
    const invalidBody = await invalid.json() as { item: { id: string } };
    expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "dispatch-confirm-2" }), params(invalidBody.item.id))).status).toBe(409);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id: invalidBody.item.id } })).toMatchObject({ status: "DRAFT" });
  });

  it("D60: trả nhà cung cấp theo supplierId lưu liên kết; chỉ gõ tên thì dùng lại hoặc tạo mới trong danh mục", async () => {
    const supplier = await prisma.supplier.create({ data: { name: "Công ty Dược B" } });
    const byId = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierId: supplier.id, reason: "Trả hàng lỗi", lines: [{ ...source, quantity: 1 }] }));
    expect(byId.status).toBe(201);
    const byIdBody = await byId.json() as { item: { id: string } };
    expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id: byIdBody.item.id } })).toMatchObject({ supplierId: supplier.id, supplierName: "Công ty Dược B" });
    const sameName = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierName: "công ty dược b", reason: "Trả hàng lỗi", lines: [{ ...source, quantity: 1 }] }));
    expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id: (await sameName.json() as { item: { id: string } }).item.id } })).toMatchObject({ supplierId: supplier.id });
    const newName = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierName: "Nhà phân phối C", reason: "Trả hàng lỗi", lines: [{ ...source, quantity: 1 }] }));
    const created = await prisma.supplier.findFirstOrThrow({ where: { name: "Nhà phân phối C" } });
    expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id: (await newName.json() as { item: { id: string } }).item.id } })).toMatchObject({ supplierId: created.id });
    expect((await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", reason: "Thiếu nhà cung cấp", lines: [{ ...source, quantity: 1 }] }))).status).toBe(400);
    expect((await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "TRA_NHA_CUNG_CAP", supplierId: randomUUID(), reason: "Nhà cung cấp không tồn tại", lines: [{ ...source, quantity: 1 }] }))).status).toBeGreaterThanOrEqual(400);
  });

  describe("D59: hủy phiếu đã xác nhận", () => {
    async function confirmedTransfer(quantity = 4) {
      const created = await createTransfer(request("http://localhost/api/inventory/transfers", { reason: "Chuyển tầng", lines: [{ sourceLocationId: source.locationId, destinationLocationId: destination.locationId, medicineId: source.medicineId, lotId: source.lotId, quantity }] }));
      const id = (await created.json() as { item: { id: string } }).item.id;
      expect((await confirmTransfer(request("http://localhost/api/inventory/transfers/confirm", { idempotencyKey: `transfer-${id}` }), params(id))).status).toBe(201);
      return id;
    }

    it("chuyển kho: bút toán đảo đưa hàng về nguồn, phiếu Đã hủy kèm lý do; gọi lại thì replay", async () => {
      const id = await confirmedTransfer();
      expect((await voidTransfer(request("http://localhost/api/inventory/transfers/void", {}), params(id))).status).toBe(400);
      const voided = await voidTransfer(request("http://localhost/api/inventory/transfers/void", { reason: "Chuyển nhầm vị trí" }), params(id));
      expect(voided.status).toBe(200);
      expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 10 });
      expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(destination) })).toMatchObject({ qtyOnHand: 0 });
      expect(await prisma.inventoryTransferDocument.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CANCELLED", voidReason: "Chuyển nhầm vị trí", voidedBy: doctor.id });
      expect(await prisma.inventoryLedger.count()).toBe(4);
      expect(await prisma.inventoryLedger.count({ where: { isReversal: true } })).toBe(2);
      expect((await voidTransfer(request("http://localhost/api/inventory/transfers/void", { reason: "Chuyển nhầm vị trí" }), params(id))).status).toBe(200);
      expect(await prisma.inventoryLedger.count()).toBe(4);
    });

    it("chuyển kho: hàng ở đích đã dùng tiếp thì từ chối và giữ nguyên", async () => {
      const id = await confirmedTransfer();
      await prisma.stockByLocation.update({ where: stockWhere(destination), data: { qtyOnHand: 1 } });
      const voided = await voidTransfer(request("http://localhost/api/inventory/transfers/void", { reason: "Chuyển nhầm" }), params(id));
      expect(voided.status).toBe(409);
      expect((await voided.json()).error.message).toContain("đã được bán, chuyển hoặc xuất");
      expect(await prisma.inventoryTransferDocument.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CONFIRMED", voidedAt: null });
      expect(await prisma.inventoryLedger.count()).toBe(2);
    });

    it("xuất kho: nhập lại đúng vị trí và lô; phiếu nháp thì không hủy theo cách này", async () => {
      const created = await createDispatch(request("http://localhost/api/inventory/dispatch", { dispatchType: "HUY", reason: "Hủy vỡ", lines: [{ ...source, quantity: 3 }] }));
      const id = (await created.json() as { item: { id: string } }).item.id;
      expect((await voidDispatch(request("http://localhost/api/inventory/dispatch/void", { reason: "Chưa xác nhận" }), params(id))).status).toBe(409);
      expect((await confirmDispatch(request("http://localhost/api/inventory/dispatch/confirm", { idempotencyKey: "dispatch-void" }), params(id))).status).toBe(201);
      expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 7 });
      expect((await voidDispatch(request("http://localhost/api/inventory/dispatch/void", { reason: "Hủy nhầm hộp còn tốt" }), params(id))).status).toBe(200);
      expect(await prisma.stockByLocation.findUniqueOrThrow({ where: stockWhere(source) })).toMatchObject({ qtyOnHand: 10 });
      expect(await prisma.inventoryDispatchDocument.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CANCELLED", voidReason: "Hủy nhầm hộp còn tốt" });
    });
  });
});
