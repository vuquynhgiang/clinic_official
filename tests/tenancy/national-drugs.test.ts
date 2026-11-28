import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { syncNationalDrugs } from "../../scripts/tenancy/national-drugs-sync.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { createProvisionServer } from "../../scripts/tenancy/provision-server.mjs";
import type { AddressInfo } from "node:net";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, updateMedicine } from "@/server/medicine/application/medicine-service";
import { getNationalDrug, searchNationalDrugs } from "@/server/medicine/application/national-drug-service";
import { commitMedicineImport } from "@/server/imports/medicine-import";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

const tenant = createTenantPrisma(appUrl(), 5);
const prisma = tenant.client;
const admin = new Client({ connectionString: adminUrl() });
const A = randomUUID();
const B = randomUUID();
const KEY = "khoa-dich-vu";
const PROVISION_TOKEN = "t".repeat(40);
const TODAY = "2026-11-27";

/** Ecosystem giả: phân trang 3 dòng/trang theo con trỏ "updated_at|id", giống `GET /catalog/drugs/changes`. */
type Item = Record<string, unknown> & { id: string; updated_at: string };
function fakeEcosystem(items: Item[]) {
  const calls: string[] = [];
  const fetchFn = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push(url);
    if (init.headers["x-service-key"] !== KEY && init.headers.authorization !== `Bearer ${PROVISION_TOKEN}`) return new Response("{}", { status: 401 });
    const after = new URL(url).searchParams.get("after");
    const sorted = [...items].sort((a, b) => `${a.updated_at}|${a.id}`.localeCompare(`${b.updated_at}|${b.id}`));
    const rest = after ? sorted.filter((item) => `${item.updated_at}|${item.id}` > after) : sorted;
    const page = rest.slice(0, 3);
    const last = page.at(-1);
    const cursor = last ? `${last.updated_at}|${last.id}` : after;
    return Response.json({ items: page, next: rest.length > 3 ? cursor : null, cursor });
  };
  return { fetchFn, calls };
}
const drug = (n: number, extra: Record<string, unknown> = {}): Item => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, national_code: `89311000${String(n).padStart(4, "0")}`,
  registration_number: `89311000${String(n).padStart(4, "0")}`, name: `Thuốc thử ${n}`, active_ingredient: n % 2 ? "Paracetamol" : "Amoxicillin",
  strength: "500mg", dosage_form: "Viên nén", packaging: "Hộp 10 vỉ x 10 viên", registrant_company: "Công ty A", registrant_country: "Việt Nam",
  manufacturer_company: "Nhà máy B", manufacturer_country: "Việt Nam", decision_number: "123/QĐ-QLD", issued_on: "2024-01-15",
  expires_on: n === 2 ? "2025-01-15" : "2029-01-15", withdrawn: n === 3, is_active: true, updated_at: `2026-11-20 10:00:00.00000${n % 3}+00`, ...extra,
});
const sync = (fetchFn: ReturnType<typeof fakeEcosystem>["fetchFn"], url = adminUrl()) => syncNationalDrugs({ url, ecosystemUrl: "http://eco.test/", serviceKey: KEY, fetchFn });

let actorA = "";

beforeAll(async () => {
  await buildTenancyDatabase();
  await admin.connect();
  for (const t of [A, B]) await admin.query("SELECT provision_tenant($1)", [t]);
  actorA = (await runWithTenant(A, () => prisma.doctorAccount.create({ data: { username: "chu", displayName: "Chủ", passwordHash: "x" } }))).id;
}, 180_000);
afterAll(async () => { await tenant.close(); await admin.end(); });

describe("danh mục thuốc dùng chung (bản sao từ Ecosystem)", () => {
  it("đồng bộ theo trang và con trỏ, kể cả nhiều dòng cùng thời điểm; chạy lại chỉ kéo dòng đổi sau con trỏ", async () => {
    const items = Array.from({ length: 7 }, (_, i) => drug(i + 1));
    const eco = fakeEcosystem(items);
    expect(await sync(eco.fetchFn)).toEqual({ synced: 7, pages: 3 });
    expect(eco.calls[0]).toBe("http://eco.test/catalog/drugs/changes?limit=500");
    expect((await admin.query("SELECT count(*)::int AS n FROM national_drugs")).rows[0].n).toBe(7);
    const state = (await admin.query("SELECT cursor, last_error FROM national_drug_sync_state")).rows[0];
    expect(state.last_error).toBeNull();

    eco.calls.length = 0;
    expect(await sync(eco.fetchFn)).toEqual({ synced: 0, pages: 1 });
    expect(new URL(eco.calls[0]).searchParams.get("after")).toBe(state.cursor);

    items[0] = drug(1, { name: "Thuốc thử 1 (đổi tên)", updated_at: "2026-11-21 08:00:00.000001+00" });
    expect((await sync(eco.fetchFn)).synced).toBe(1);
    expect((await admin.query("SELECT name FROM national_drugs WHERE id = $1", [items[0].id])).rows[0].name).toBe("Thuốc thử 1 (đổi tên)");
  });

  it("khóa sai hoặc vai trò ứng dụng: không ghi gì, lỗi được lưu lại để quản trị thấy", async () => {
    const eco = fakeEcosystem([drug(9)]);
    await expect(syncNationalDrugs({ url: adminUrl(), ecosystemUrl: "http://eco.test", serviceKey: "sai", fetchFn: eco.fetchFn })).rejects.toThrow(/HTTP 401/);
    expect((await admin.query("SELECT last_error FROM national_drug_sync_state")).rows[0].last_error).toMatch(/HTTP 401/);
    await expect(sync(eco.fetchFn, appUrl())).rejects.toThrow(/quản trị/);
    expect((await admin.query("SELECT count(*)::int AS n FROM national_drugs WHERE id = $1", [drug(9).id])).rows[0].n).toBe(0);
  });

  it("mọi phòng khám đọc được, vai trò ứng dụng không ghi được", async () => {
    for (const t of [A, B]) expect(await runWithTenant(t, () => prisma.nationalDrug.count())).toBe(7);
    await expect(runWithTenant(A, () => prisma.$executeRaw`UPDATE national_drugs SET name = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(runWithTenant(A, () => prisma.$executeRaw`DELETE FROM national_drug_sync_state`)).rejects.toThrow(/permission denied/);
  });

  it("tra theo tên, hoạt chất, số đăng ký; kèm gợi ý quy đổi, cờ hết hạn và rút số đăng ký", async () => {
    const byIngredient = await runWithTenant(A, () => searchNationalDrugs(prisma, "amoxi", TODAY));
    expect(byIngredient.map((d) => d.name).sort()).toEqual(["Thuốc thử 2", "Thuốc thử 4", "Thuốc thử 6"]);
    const [one] = await runWithTenant(A, () => searchNationalDrugs(prisma, "893110000002", TODAY));
    expect(one).toMatchObject({ name: "Thuốc thử 2", expired: true, withdrawn: false, issuedOn: "2024-01-15", suggestion: { unitBase: "Hộp", conversionUnit: 100 } });
    const withdrawn = await runWithTenant(A, () => getNationalDrug(prisma, drug(3).id, TODAY));
    expect(withdrawn).toMatchObject({ withdrawn: true, expired: false, registrantCompany: "Công ty A" });
    expect(await runWithTenant(A, () => searchNationalDrugs(prisma, "a", TODAY))).toEqual([]); // ít hơn 2 ký tự
  });

  it("thuốc của phòng khám liên kết thuốc chuẩn; sửa không gửi liên kết thì giữ, gửi null thì gỡ; id không tồn tại bị từ chối", async () => {
    const repository = new PrismaMedicineRepository(prisma);
    const base = { name: "Para 500", medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: 100, price: 1000, purchasePrice: 50000, reorderThreshold: 0 };
    const created = await runWithTenant(A, () => createMedicine({ ...base, nationalDrugId: drug(5).id }, actorA, repository));
    expect(created.nationalDrugId).toBe(drug(5).id);
    const kept = await runWithTenant(A, () => updateMedicine(created.id, { ...base, name: "Para 500 (sửa)" }, actorA, repository));
    expect(kept.nationalDrugId).toBe(drug(5).id);
    const unlinked = await runWithTenant(A, () => updateMedicine(created.id, { ...base, nationalDrugId: null }, actorA, repository));
    expect(unlinked.nationalDrugId).toBeNull();
    await expect(runWithTenant(A, () => createMedicine({ ...base, name: "Lạ", nationalDrugId: randomUUID() }, actorA, repository))).rejects.toThrow(/không tồn tại/);
  });

  it("nhập danh mục bằng file: số đăng ký khớp thuốc chuẩn thì tự liên kết, không khớp thì để trống", async () => {
    const results = await runWithTenant(A, () => commitMedicineImport(prisma, actorA, [
      { rowNumber: 2, action: "create", values: { name: "Amox nhập file", unitBase: "Hộp", medicineType: "Thuốc uống", price: 1000, purchasePrice: 500, registrationNumber: "893110000004" } },
      { rowNumber: 3, action: "create", values: { name: "Thuốc ngoài danh mục", unitBase: "Hộp", medicineType: "Thuốc uống", price: 1000, purchasePrice: 500, registrationNumber: "VD-99999-99" } },
    ]));
    expect(results.map((r) => r.outcome)).toEqual(["created", "created"]);
    const rows = await runWithTenant(A, () => prisma.medicine.findMany({ where: { id: { in: results.map((r) => r.id!) } }, select: { name: true, nationalDrugId: true }, orderBy: { name: "asc" } }));
    expect(rows).toEqual([{ name: "Amox nhập file", nationalDrugId: drug(4).id }, { name: "Thuốc ngoài danh mục", nationalDrugId: null }]);
  });

  it("nút Đồng bộ ngay của Super Admin: dịch vụ cấp phát kéo về bằng token cấp phát, trả trạng thái; chạy chồng thì 409", async () => {
    const eco = fakeEcosystem([...Array.from({ length: 7 }, (_, i) => drug(i + 1)), drug(10, { updated_at: "2026-11-25 09:00:00.000001+00" })]);
    const server = createProvisionServer({ databaseUrl: adminUrl(), token: PROVISION_TOKEN, ecosystemUrl: "http://eco.test", fetchFn: eco.fetchFn });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = (path: string, method = "POST", token = PROVISION_TOKEN) => fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` } });
    try {
      expect((await call("/national-drugs/sync", "POST", "sai".repeat(14))).status).toBe(401);

      const response = await call("/national-drugs/sync");
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ synced: 1, status: { total: 8, lastError: null } });
      expect(body.status.lastRunAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(eco.calls.length).toBeGreaterThan(0);

      const status = await (await call("/national-drugs/status", "GET")).json();
      expect(status).toMatchObject({ total: 8, usable: 7 }); // thuốc 3 đã rút số đăng ký

      const holder = new Client({ connectionString: adminUrl() });
      await holder.connect();
      await holder.query("SELECT pg_advisory_lock(7315002)"); // giả lập một lần đồng bộ khác đang chạy
      try {
        const busy = await call("/national-drugs/sync");
        expect(busy.status).toBe(409);
        expect((await busy.json()).error).toBe("SYNC_RUNNING");
        expect((await admin.query("SELECT last_error FROM national_drug_sync_state")).rows[0].last_error).toBeNull(); // không ghi đè trạng thái
      } finally {
        await holder.end();
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
