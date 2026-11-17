import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listSuppliers, POST as createSupplier } from "@/app/api/inventory/suppliers/route";
import { GET as listReceipts, POST as createReceipt } from "@/app/api/inventory/receipts/route";
import { PATCH as updateReceipt } from "@/app/api/inventory/receipts/[id]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
let locationId = "";
let medicineId = "";
const post = (url: string, body: unknown, method = "POST") => new Request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const payload = (extra: Record<string, unknown> = {}) => ({ receiptDate: "2026-11-14", lines: [{ medicineId, lotNumber: "L1", expiredDate: "2035-01-01", quantity: 5, purchasePrice: 1000, allocations: [{ locationId, quantity: 5 }] }], ...extra });
const json = async (response: Response) => (await response.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "hash" } });
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
  locationId = (await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho", storageType: "KE", level: 1 } })).id;
  medicineId = (await prisma.medicine.create({ data: { name: "Thuốc A", unitBase: "PIECE", price: 2000, conversionUnit: 1 } })).id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("nhà cung cấp trên phiếu nhập", () => {
  it("tạo nhanh: tên bắt buộc; trùng tên (không phân biệt hoa thường, khoảng trắng) dùng lại bản cũ", async () => {
    expect((await createSupplier(post("http://x/api/inventory/suppliers", { name: "  " }))).status).toBe(400);
    const first = await createSupplier(post("http://x/api/inventory/suppliers", { name: "Công ty  Dược A", taxCode: "0312345678", phone: "0901234567" }));
    expect(first.status).toBe(201);
    const created = (await json(first)).item;
    expect(created).toMatchObject({ name: "Công ty Dược A", taxCode: "0312345678" });
    const again = await createSupplier(post("http://x/api/inventory/suppliers", { name: "CÔNG TY DƯỢC a" }));
    expect(again.status).toBe(200);
    expect(await json(again)).toMatchObject({ existing: true, item: { id: created.id } });
    expect(await prisma.supplier.count()).toBe(1);
    expect((await json(await listSuppliers(new Request("http://x/api/inventory/suppliers?search=dược")))).items).toHaveLength(1);
  });

  it("phiếu chọn một nhà cung cấp, đổi được khi còn nháp, bỏ trống được, nhà cung cấp lạ bị từ chối", async () => {
    const a = (await json(await createSupplier(post("http://x/api/inventory/suppliers", { name: "NCC A" })))).item.id as string;
    const b = (await json(await createSupplier(post("http://x/api/inventory/suppliers", { name: "NCC B" })))).item.id as string;
    const created = await createReceipt(post("http://x/api/inventory/receipts", payload({ supplierId: a })));
    expect(created.status).toBe(201);
    const receipt = (await json(created)).item;
    expect(receipt.supplier).toMatchObject({ id: a, name: "NCC A" });
    const updated = await updateReceipt(post(`http://x/api/inventory/receipts/${receipt.id}`, payload({ supplierId: b }), "PATCH"), { params: Promise.resolve({ id: receipt.id }) });
    expect(updated.status).toBe(200);
    expect((await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).supplierId).toBe(b);
    expect((await updateReceipt(post(`http://x/api/inventory/receipts/${receipt.id}`, payload({ supplierId: null }), "PATCH"), { params: Promise.resolve({ id: receipt.id }) })).status).toBe(200);
    expect((await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).supplierId).toBeNull();
    expect((await createReceipt(post("http://x/api/inventory/receipts", payload({ supplierId: randomUUID() })))).status).toBeGreaterThanOrEqual(400);
    expect((await createReceipt(post("http://x/api/inventory/receipts", payload({ supplierId: "khong-phai-uuid" })))).status).toBe(400);
  });

  it("danh sách phiếu trả nhà cung cấp và tìm theo tên nhà cung cấp", async () => {
    const id = (await json(await createSupplier(post("http://x/api/inventory/suppliers", { name: "Dược phẩm Minh Châu" })))).item.id as string;
    await createReceipt(post("http://x/api/inventory/receipts", payload({ supplierId: id })));
    await createReceipt(post("http://x/api/inventory/receipts", payload()));
    const all = await json(await listReceipts(new Request("http://x/api/inventory/receipts")));
    expect(all.items.filter((item: { supplier: unknown }) => item.supplier)).toHaveLength(1);
    const found = await json(await listReceipts(new Request("http://x/api/inventory/receipts?search=minh%20ch%C3%A2u")));
    expect(found.items).toHaveLength(1);
    expect(found.items[0].supplier.name).toBe("Dược phẩm Minh Châu");
  });
});
