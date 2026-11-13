import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listMedicines, PATCH as patchMedicine, POST as createMedicine } from "@/app/api/medicines/route";
import { GET as listReceipts } from "@/app/api/inventory/receipts/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let medicineId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const req = (method: string, path: string, body?: unknown) => new Request(`http://localhost/api/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });

const medicineForm = { barcode: null, name: "Paracetamol 500mg", unitBase: "Hộp", description: "", price: 12_000, purchasePrice: 5_000, conversionUnit: 10, reorderThreshold: 20, medicineType: "Thuốc uống" };

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h" } })).id;
  medicineId = (await prisma.medicine.create({ data: { name: "Paracetamol 500mg", unitBase: "BOX", conversionUnit: 10, price: 12_000, purchasePrice: 5_000 } })).id;
  const location = await prisma.location.create({ data: { code: "KE-1", warehouse: "Kho", shelfCode: "A", level: 1, storageType: "KE", active: true } });
  await prisma.inventoryReceipt.create({ data: { receiptCode: `NK${randomUUID().slice(0, 6)}`, receiptDate: new Date("2026-11-01T00:00:00.000Z"), lines: { create: { medicineId, lotNumber: "L1", expiredDate: new Date("2030-01-01T00:00:00.000Z"), quantity: 10, purchasePrice: 5_000, allocations: { create: [{ locationId: location.id, quantity: 10 }] } } } } });
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const text = async (response: Response) => JSON.stringify(await response.json());

describe("che giá nhập theo stock.cost.view (enforce)", () => {
  it("danh mục thuốc: thủ kho và quản lý thấy giá nhập, bác sĩ và dược sĩ không (kể cả lồng sâu), giá bán vẫn thấy", async () => {
    for (const roles of [["STOREKEEPER"], ["MANAGER"]]) {
      as(roles);
      const body = await text(await listMedicines(req("GET", "medicines?active=all")));
      expect(body, roles.join()).toContain("purchasePrice");
    }
    for (const roles of [["DOCTOR"], ["PHARMACIST"]]) {
      as(roles);
      const response = await listMedicines(req("GET", "medicines?active=all"));
      expect(response.status).toBe(200);
      const body = await text(response);
      expect(body, roles.join()).not.toContain("purchasePrice");
      expect(body).toContain("12000"); // giá bán vẫn hiển thị
    }
    as([], true);
    expect(await text(await listMedicines(req("GET", "medicines?active=all")))).toContain("purchasePrice");
  });

  it("phiếu nhập: dược sĩ xem được danh sách nhưng không thấy giá nhập; thủ kho thấy", async () => {
    as(["PHARMACIST"]);
    const hidden = await listReceipts(req("GET", "inventory/receipts"));
    expect(hidden.status).toBe(200);
    expect(await text(hidden)).not.toContain("purchasePrice");
    as(["STOREKEEPER"]);
    expect(await text(await listReceipts(req("GET", "inventory/receipts")))).toContain("purchasePrice");
  });

  it("chế độ off và shadow không che gì", async () => {
    as(["PHARMACIST"]);
    for (const mode of ["off", "shadow"]) {
      vi.stubEnv("RBAC_MODE", mode);
      expect(await text(await listMedicines(req("GET", "medicines?active=all"))), mode).toContain("purchasePrice");
    }
  });

  it("dược sĩ sửa thuốc: giá nhập đang lưu được giữ nguyên dù form gửi gì; thủ kho sửa được giá nhập", async () => {
    as(["PHARMACIST"]);
    const edit = await patchMedicine(req("PATCH", "medicines", { id: medicineId, ...medicineForm, name: "Paracetamol 650mg", purchasePrice: 1 }));
    expect(edit.status).toBe(200);
    const after = await prisma.medicine.findUniqueOrThrow({ where: { id: medicineId } });
    expect(after).toMatchObject({ name: "Paracetamol 650mg", purchasePrice: 5_000 });
    expect(await text(edit)).not.toContain("purchasePrice");
    as(["STOREKEEPER"]);
    expect((await patchMedicine(req("PATCH", "medicines", { id: medicineId, ...medicineForm, name: "Paracetamol 650mg", purchasePrice: 6_000 }))).status).toBe(200);
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: medicineId } })).purchasePrice).toBe(6_000);
  });

  it("thêm thuốc cần cả catalog.manage và stock.cost.view: dược sĩ bị chặn, thủ kho tạo được", async () => {
    as(["PHARMACIST"]);
    expect((await createMedicine(req("POST", "medicines", { ...medicineForm, name: "Thuốc mới" }))).status).toBe(403);
    as(["STOREKEEPER"]);
    expect((await createMedicine(req("POST", "medicines", { ...medicineForm, name: "Thuốc mới" }))).status).toBe(201);
  });
});
