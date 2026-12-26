import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/inventory/receipts/[id]/route";
import { GET as listReceipts, POST } from "@/app/api/inventory/receipts/route";
import { POST as closeReceipt } from "@/app/api/inventory/receipts/[id]/close/route";
import { POST as voidReceipt } from "@/app/api/inventory/receipts/[id]/void/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { resetTestDatabase } from "./test-database";
import { clinicToday } from "@/shared/clinic-date";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let locationId = "";
let medicineId = "";

async function seed() {
  const doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ test", passwordHash: "hash" } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 1 } });
  const medicine = await prisma.medicine.create({ data: { name: `Thuốc ${randomUUID()}`, unitBase: "BOX", purchasePrice: 1000, price: 1200 } });
  doctorId = doctor.id;
  locationId = location.id;
  medicineId = medicine.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

function payload(overrides: Record<string, unknown> = {}) {
  const expiry = new Date();
  expiry.setDate(expiry.getDate() + 30);
  const expiredDate = expiry.toISOString().slice(0, 10);
  const receiptDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  return { receiptCode: `NK-${randomUUID()}`, receiptDate, locationId, lines: [{ medicineId, lotNumber: "LOT-SHARED", expiredDate, quantity: 5, purchasePrice: 1000 }], ...overrides };
}

beforeEach(async () => { await resetTestDatabase(prisma); await seed(); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Inventory receipt API", () => {
  it("từ chối tạo phiếu khi chưa đăng nhập", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    const response = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    expect(response.status).toBe(401);
    expect(await prisma.inventoryReceipt.count()).toBe(0);
  });

  it("từ chối mọi endpoint phiếu khi chưa đăng nhập", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await listReceipts(new Request("http://localhost/api/inventory/receipts"))).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await PATCH(new Request("http://localhost/api/inventory/receipts/not-authenticated", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ id: randomUUID() }) })).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await closeReceipt(new Request("http://localhost/api/inventory/receipts/not-authenticated/close", { method: "POST", body: JSON.stringify({ action: "CLOSE" }) }), { params: Promise.resolve({ id: randomUUID() }) })).status).toBe(401);
  });

  it("GET trả truy vết người tạo, người cập nhật gần nhất và sắp xếp theo cột", async () => {
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    const list = async (query: string) => (await (await listReceipts(new Request(`http://localhost/api/inventory/receipts${query}`))).json()) as { items: Array<{ receiptCode: string; trace: { createdBy: string | null; createdAt: string | null; updatedBy: string | null; updatedAt: string | null } }> };
    const asc = await list("?sort=receiptCode&dir=asc");
    expect(asc.items.map((item) => item.receiptCode)).toEqual([...asc.items.map((item) => item.receiptCode)].sort());
    expect((await list("?sort=receiptCode&dir=desc")).items[0]!.receiptCode).toBe(asc.items[asc.items.length - 1]!.receiptCode);
    // Trường sắp xếp lạ bị bỏ qua (về mặc định) thay vì làm lỗi.
    expect((await listReceipts(new Request("http://localhost/api/inventory/receipts?sort=hack;drop&dir=asc"))).status).toBe(200);
    expect(asc.items[0]!.trace).toMatchObject({ createdBy: expect.any(String), createdAt: expect.any(String), updatedBy: expect.any(String), updatedAt: expect.any(String) });
  });

  it("GET trả danh sách phiếu cùng detail lồng và mã phiếu kế tiếp", async () => {
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    const response = await listReceipts(new Request(`http://localhost/api/inventory/receipts?date=${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())}`));
    const body = await response.json() as { items: unknown[]; nextReceiptCode: string };
    expect(response.status).toBe(200);
    expect(body.items[0] as Record<string, unknown>).toMatchObject({ lines: [{ medicine: { name: expect.any(String) }, allocations: [{ locationId, quantity: expect.any(Number), location: { id: locationId } }] }] });
    expect(body.nextReceiptCode).toMatch(/^NK\d{6}-002$/);
  });

  it("GET hỗ trợ phân trang và tìm kiếm theo ghi chú", async () => {
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ notes: "Phiếu A" })) }));
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ notes: "Phiếu B đặc biệt" })) }));
    await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ notes: "Phiếu C" })) }));
    const page1 = await listReceipts(new Request("http://localhost/api/inventory/receipts?page=1&pageSize=2"));
    const page1Body = await page1.json() as { items: unknown[]; page: number; pageSize: number; total: number; totalPages: number };
    expect(page1.status).toBe(200);
    expect(page1Body).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(page1Body.items).toHaveLength(2);
    const page2Body = await (await listReceipts(new Request("http://localhost/api/inventory/receipts?page=2&pageSize=2"))).json() as { items: unknown[] };
    expect(page2Body.items).toHaveLength(1);
    const searchedBody = await (await listReceipts(new Request(`http://localhost/api/inventory/receipts?search=${encodeURIComponent("đặc biệt")}`))).json() as { items: Array<{ notes: string | null }>; total: number };
    expect(searchedBody.total).toBe(1);
    expect(searchedBody.items[0].notes).toBe("Phiếu B đặc biệt");
    expect((await listReceipts(new Request("http://localhost/api/inventory/receipts?page=0"))).status).toBe(400);
  });

  it("tạo phiếu Nháp, mặc định số lô ddMMyyyy và chưa ghi ledger", async () => {
    const body = payload({ lines: [{ medicineId, expiredDate: payload().lines[0].expiredDate, quantity: 2, purchasePrice: 1000 }] });
    const response = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }));
    expect(response.status).toBe(201);
    const receipt = await prisma.inventoryReceipt.findFirstOrThrow({ include: { lines: true } });
    const today = new Date();
    const expectedLot = `${new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).format(today).replaceAll("/", "")}`;
    expect(receipt.status).toBe("DRAFT");
    expect(receipt.lines[0]).toMatchObject({ lotNumber: expectedLot, quantity: 2 });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("tự sinh mã phiếu theo ngày và không nhận mã do client truyền", async () => {
    const body = payload({ receiptCode: "CLIENT-CANNOT-EDIT" });
    expect((await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }))).status).toBe(201);
    expect((await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }))).status).toBe(201);
    const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).reduce<Record<string, string>>((result, part) => { result[part.type] = part.value; return result; }, {});
    const prefix = `NK${todayParts.day}${todayParts.month}${todayParts.year.slice(-2)}-`;
    const receipts = await prisma.inventoryReceipt.findMany({ orderBy: { createdAt: "asc" }, select: { receiptCode: true } });
    expect(receipts.map((receipt) => receipt.receiptCode)).toEqual([`${prefix}001`, `${prefix}002`]);
  });

  it("lưu đúng ngày nhập và hạn dùng client gửi, mã phiếu cùng ngày với ngày lưu", async () => {
    const body = payload();
    expect((await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }))).status).toBe(201);
    const receipt = await prisma.inventoryReceipt.findFirstOrThrow({ include: { lines: true } });
    const [year, month, day] = body.receiptDate.split("-");
    expect(receipt.receiptDate.toISOString().slice(0, 10)).toBe(body.receiptDate);
    expect(receipt.lines[0].expiredDate.toISOString().slice(0, 10)).toBe(body.lines[0].expiredDate);
    expect(receipt.receiptCode).toBe(`NK${day}${month}${year.slice(-2)}-001`);
  });

  it("retry tạo phiếu nhập cùng Idempotency-Key replay đúng phiếu, khác payload thì conflict", async () => {
    const create = (body: unknown) => POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", headers: { "Idempotency-Key": "receipt-create-retry-1" }, body: JSON.stringify(body) }));
    const first = await create(payload());
    const second = await create(payload());
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await second.json() as { item: { id: string } }).item.id).toBe((await first.json() as { item: { id: string } }).item.id);
    expect(await prisma.inventoryReceipt.count()).toBe(1);
    const conflict = await create(payload({ notes: "Payload khác" }));
    expect(conflict.status).toBe(409);
    expect(await prisma.inventoryReceipt.count()).toBe(1);
  });

  it("tạo phiếu nhập đồng thời cấp mã tăng dần không trùng", async () => {
    const responses = await Promise.all(Array.from({ length: 5 }, () => POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }))));
    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
    const codes = (await prisma.inventoryReceipt.findMany({ select: { receiptCode: true } })).map((receipt) => receipt.receiptCode).sort();
    expect(new Set(codes).size).toBe(5);
    expect(codes.map((code) => code.slice(-3))).toEqual(["001", "002", "003", "004", "005"]);
  });

  it("trả lỗi detail ngay và không ghi dữ liệu", async () => {
    const body = payload({ lines: [{ ...payload().lines[0], expiredDate: "2020-01-01", quantity: 0 }] });
    const response = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }));
    expect(response.status).toBe(400);
    expect(await prisma.inventoryReceipt.count()).toBe(0);
  });

  it("D61: từ chối lô có hạn dùng đúng hôm nay (FEFO coi là đã hết hạn); hạn ngày mai thì nhận", async () => {
    const today = clinicToday();
    const body = payload({ receiptDate: today, lines: [{ ...payload().lines[0], expiredDate: today }] });
    const response = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(body) }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("Hạn dùng phải sau hôm nay");
    expect(await prisma.inventoryReceipt.count()).toBe(0);
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const ok = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ receiptDate: today, lines: [{ ...payload().lines[0], expiredDate: tomorrow }] })) }));
    expect(ok.status).toBe(201);
  });

  it("sửa được DRAFT, nhưng từ chối sửa phiếu đã khóa", async () => {
    const createResponse = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    const created = (await createResponse.json() as { item: { id: string } }).item;
    const editResponse = await PATCH(new Request(`http://localhost/api/inventory/receipts/${created.id}`, { method: "PATCH", body: JSON.stringify(payload({ receiptCode: undefined, notes: "Đã sửa", lines: [{ ...payload().lines[0], quantity: 9 }] })) }), { params: Promise.resolve({ id: created.id }) });
    expect(editResponse.status).toBe(200);
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: created.id }, include: { lines: true } })).toMatchObject({ status: "DRAFT", notes: "Đã sửa", lines: [{ quantity: 9 }] });
    await finalizeInventoryReceipt(created.id, doctorId, "CLOSE", new PrismaInventoryReceiptRepository(prisma));
    const lockedEdit = await PATCH(new Request(`http://localhost/api/inventory/receipts/${created.id}`, { method: "PATCH", body: JSON.stringify(payload()) }), { params: Promise.resolve({ id: created.id }) });
    expect(lockedEdit.status).toBe(409);
  });

  it("CLOSE qua HTTP khóa phiếu mà không ghi nhận tồn", async () => {
    const createResponse = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    const created = (await createResponse.json() as { item: { id: string } }).item;
    const response = await closeReceipt(new Request(`http://localhost/api/inventory/receipts/${created.id}/close`, { method: "POST", body: JSON.stringify({ action: "CLOSE" }) }), { params: Promise.resolve({ id: created.id }) });
    expect(response.status).toBe(200);
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ status: "CLOSED" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("từ chối finalize khi thiếu action thay vì mặc định ghi nhận tồn", async () => {
    const createResponse = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }));
    const created = (await createResponse.json() as { item: { id: string } }).item;
    const response = await closeReceipt(new Request(`http://localhost/api/inventory/receipts/${created.id}/close`, { method: "POST", body: "{}" }), { params: Promise.resolve({ id: created.id }) });
    expect(response.status).toBe(400);
    expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ status: "DRAFT" });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("cho phép cùng số lô với hai hạn dùng và ghi nhận hai lot variant", async () => {
    const first = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ receiptCode: "NK-VARIANT-1" })) }));
    const firstId = (await first.json() as { item: { id: string } }).item.id;
    const secondExpiry = new Date();
    secondExpiry.setDate(secondExpiry.getDate() + 60);
    const second = await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload({ receiptCode: "NK-VARIANT-2", lines: [{ ...payload().lines[0], expiredDate: secondExpiry.toISOString().slice(0, 10), quantity: 7 }] })) }));
    const secondId = (await second.json() as { item: { id: string } }).item.id;
    expect((await closeReceipt(new Request("http://localhost/api/inventory/receipts/close", { method: "POST", body: JSON.stringify({ action: "CONFIRM" }) }), { params: Promise.resolve({ id: firstId }) })).status).toBe(200);
    expect((await closeReceipt(new Request("http://localhost/api/inventory/receipts/close", { method: "POST", body: JSON.stringify({ action: "CONFIRM" }) }), { params: Promise.resolve({ id: secondId }) })).status).toBe(200);
    expect(await prisma.lot.count({ where: { medicineId, lotNumber: "LOT-SHARED" } })).toBe(2);
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  describe("D59: hủy phiếu nhập đã xác nhận", () => {
    const voidRequest = (id: string, body: unknown) => voidReceipt(new Request(`http://localhost/api/inventory/receipts/${id}/void`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    async function confirmedReceipt() {
      const created = (await (await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }))).json() as { item: { id: string } }).item;
      expect((await closeReceipt(new Request("http://localhost/api/inventory/receipts/close", { method: "POST", body: JSON.stringify({ action: "CONFIRM" }) }), { params: Promise.resolve({ id: created.id }) })).status).toBe(200);
      return created.id;
    }

    it("trừ lại tồn bằng điều chỉnh âm, giữ bút toán gốc, lưu lý do; gọi lại thì replay", async () => {
      const id = await confirmedReceipt();
      expect(await prisma.stockByLocation.aggregate({ _sum: { qtyOnHand: true } })).toMatchObject({ _sum: { qtyOnHand: 5 } });
      expect((await voidRequest(id, { reason: "ab" })).status).toBe(400);
      const response = await voidRequest(id, { reason: "Nhập nhầm nhà cung cấp" });
      expect(response.status).toBe(200);
      expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CANCELLED", voidReason: "Nhập nhầm nhà cung cấp", voidedBy: doctorId });
      expect(await prisma.stockByLocation.aggregate({ _sum: { qtyOnHand: true } })).toMatchObject({ _sum: { qtyOnHand: 0 } });
      const ledgers = await prisma.inventoryLedger.findMany({ orderBy: { performedAt: "asc" } });
      expect(ledgers.map((ledger) => [ledger.type, ledger.qtyDelta])).toEqual([["NHAP", 5], ["DIEU_CHINH", -5]]);
      expect(ledgers[1]!.adjustmentId).not.toBeNull();
      expect(await prisma.auditEvent.count({ where: { action: "INVENTORY_RECEIPT_VOIDED", objectId: id } })).toBe(1);
      expect((await voidRequest(id, { reason: "Nhập nhầm nhà cung cấp" })).status).toBe(200);
      expect(await prisma.inventoryLedger.count()).toBe(2);
      const reconfirm = await closeReceipt(new Request("http://localhost/api/inventory/receipts/close", { method: "POST", body: JSON.stringify({ action: "CONFIRM" }) }), { params: Promise.resolve({ id }) });
      expect(reconfirm.status).toBe(409);
      expect(await prisma.inventoryLedger.count()).toBe(2);
    });

    it("từ chối khi hàng đã dùng một phần, và từ chối phiếu nháp", async () => {
      const id = await confirmedReceipt();
      await prisma.stockByLocation.updateMany({ data: { qtyOnHand: 3 } });
      const response = await voidRequest(id, { reason: "Nhập nhầm" });
      expect(response.status).toBe(409);
      expect((await response.json()).error.message).toContain("đã được bán, chuyển hoặc xuất");
      expect(await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "CONFIRMED", voidedAt: null });
      expect(await prisma.inventoryLedger.count()).toBe(1);
      const draft = (await (await POST(new Request("http://localhost/api/inventory/receipts", { method: "POST", body: JSON.stringify(payload()) }))).json() as { item: { id: string } }).item;
      expect((await voidRequest(draft.id, { reason: "Không phải phiếu đã xác nhận" })).status).toBe(409);
    });
  });
});
