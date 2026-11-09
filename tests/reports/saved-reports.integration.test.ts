import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/reports/saved/route";
import { DELETE as deleteRoute, GET as getRoute, PATCH as patchRoute } from "@/app/api/reports/saved/[id]/route";
import { POST as runRoute } from "@/app/api/reports/run/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { setPermissionResolver } from "@/server/reports/application/permissions";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let owner = ""; let other = "";
const as = (id: string) => mockedDoctor.mockResolvedValue({ id, username: id, displayName: id, sessionId: "s" });

const def = (extra: Record<string, unknown> = {}) => ({ dataset: "stock_by_location", columns: ["medicineName", "qtyOnHand"], ...extra });
const json = (method: string, body: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/api/reports/saved", { method, body: JSON.stringify(body), headers });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
type Item = { id: string; name: string; shared: boolean; owned: boolean; definition: { dataset: string } };
const create = async (body: unknown, headers: Record<string, string> = {}) => { const response = await createRoute(json("POST", body, headers)); return { status: response.status, body: await response.json() as { item?: Item; error?: { code: string } } }; };
const list = async () => (await (await listRoute()).json() as { items: Item[] }).items;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  owner = (await prisma.doctorAccount.create({ data: { username: `a-${randomUUID()}`, displayName: "A", passwordHash: "h" } })).id;
  other = (await prisma.doctorAccount.create({ data: { username: `b-${randomUUID()}`, displayName: "B", passwordHash: "h" } })).id;
  as(owner);
  const location = await prisma.location.create({ data: { code: "KE-1", warehouse: "Kho", shelfCode: "A", level: 1, storageType: "KE" } });
  for (const [index, name] of ["Alpha", "Beta", "Gamma"].entries()) {
    const medicine = await prisma.medicine.create({ data: { name, unitBase: "BOX" } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: `L${index}`, expiredDate: new Date("2030-01-01T00:00:00.000Z") } });
    await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: (index + 1) * 10 } });
  }
});
afterEach(() => setPermissionResolver(null));
afterAll(async () => { setPermissionResolver(null); await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("báo cáo đã lưu", () => {
  it("tạo, liệt kê, mở, sửa, xóa; có audit; retry cùng key không tạo trùng", async () => {
    const key = randomUUID();
    const first = await create({ name: "  Tồn theo thuốc  ", definition: def() }, { "Idempotency-Key": key });
    expect(first.status).toBe(201);
    expect(first.body.item).toMatchObject({ name: "Tồn theo thuốc", shared: false, owned: true });
    const replay = await create({ name: "Tồn theo thuốc", definition: def() }, { "Idempotency-Key": key });
    expect(replay.status).toBe(200);
    expect(replay.body.item?.id).toBe(first.body.item?.id);
    expect((await create({ name: "Khác", definition: def() }, { "Idempotency-Key": key })).status).toBe(409);
    expect(await prisma.reportDefinition.count()).toBe(1);
    const id = first.body.item!.id;
    expect((await list()).map((item) => item.id)).toEqual([id]);
    expect((await (await getRoute(new Request("http://localhost"), ctx(id))).json() as { item: Item }).item.definition.dataset).toBe("stock_by_location");

    const patched = await patchRoute(json("PATCH", { name: "Đổi tên", definition: def({ columns: ["lotNumber"] }) }), ctx(id));
    expect(patched.status).toBe(200);
    expect((await patched.json() as { item: Item }).item.name).toBe("Đổi tên");
    expect((await patchRoute(json("PATCH", { definition: def({ columns: ["khong_co"] }) }), ctx(id))).status).toBe(400);
    expect((await deleteRoute(new Request("http://localhost", { method: "DELETE" }), ctx(id))).status).toBe(204);
    expect(await list()).toEqual([]);
    expect((await getRoute(new Request("http://localhost"), ctx(id))).status).toBe(404);
    expect((await prisma.auditEvent.findMany({ where: { objectType: "report_definition" }, orderBy: { createdAt: "asc" } })).map((event) => event.action)).toEqual(["report.create", "report.update", "report.delete"]);
  });

  it("từ chối tên rỗng, định nghĩa sai và key quá dài", async () => {
    expect((await create({ name: " ", definition: def() })).status).toBe(400);
    expect((await create({ name: "x".repeat(121), definition: def() })).status).toBe(400);
    expect((await create({ name: "Sai", definition: def({ columns: ["khong_co"] }) })).status).toBe(400);
    expect((await create({ name: "Sai", definition: { dataset: "khong_co", columns: ["a"] } })).status).toBe(400);
    expect((await create({ name: "Dài", definition: def() }, { "Idempotency-Key": "k".repeat(101) })).status).toBe(400);
    expect(await prisma.reportDefinition.count()).toBe(0);
  });

  it("báo cáo riêng tư chỉ chủ thấy; chia sẻ thì người khác thấy nhưng chỉ chủ (hoặc report.manage) sửa/xóa", async () => {
    const mine = (await create({ name: "Riêng", definition: def() })).body.item!;
    const shared = (await create({ name: "Chung", definition: def(), shared: true })).body.item!;
    as(other);
    expect((await list()).map((item) => item.name)).toEqual(["Chung"]);
    expect((await list())[0].owned).toBe(false);
    expect((await getRoute(new Request("http://localhost"), ctx(mine.id))).status).toBe(404);
    expect((await getRoute(new Request("http://localhost"), ctx(shared.id))).status).toBe(200);
    // Không có report.manage: không sửa, không xóa, không chia sẻ báo cáo của mình.
    setPermissionResolver((_actor, permission) => permission !== "report.manage");
    expect((await patchRoute(json("PATCH", { name: "Chiếm" }), ctx(shared.id))).status).toBe(403);
    expect((await deleteRoute(new Request("http://localhost", { method: "DELETE" }), ctx(shared.id))).status).toBe(403);
    expect((await create({ name: "Muốn chia sẻ", definition: def(), shared: true })).status).toBe(403);
    expect((await create({ name: "Của B", definition: def() })).status).toBe(201);
    setPermissionResolver(null);
    // Có report.manage: sửa được báo cáo của người khác.
    expect((await patchRoute(json("PATCH", { name: "Đổi bởi quản lý" }), ctx(shared.id))).status).toBe(200);
  });

  it("người thiếu quyền dataset không thấy và không chạy được báo cáo được chia sẻ; thiếu report.create không tạo được", async () => {
    const shared = (await create({ name: "Chung", definition: def(), shared: true })).body.item!;
    as(other);
    setPermissionResolver((_actor, permission) => permission !== "dataset.inventory");
    expect(await list()).toEqual([]);
    expect((await getRoute(new Request("http://localhost"), ctx(shared.id))).status).toBe(403);
    expect((await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ definition: def() }) }))).status).toBe(403);
    setPermissionResolver((_actor, permission) => permission !== "report.create");
    expect((await create({ name: "Mới", definition: def() })).status).toBe(403);
    setPermissionResolver(null);
    expect((await list()).length).toBe(1);
  });

  it("mở lại báo cáo đã lưu cho kết quả giống lúc chạy; trường bị bỏ khỏi catalog báo lỗi dễ hiểu", async () => {
    const definition = def({ orderBy: [{ field: "qtyOnHand", dir: "desc" }] });
    const run = async (body: unknown) => (await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ definition: body }) }))).json() as Promise<{ rows?: unknown[]; error?: { message: string } }>;
    const before = await run(definition);
    const saved = (await create({ name: "Lưu", definition })).body.item!;
    const reopened = (await (await getRoute(new Request("http://localhost"), ctx(saved.id))).json() as { item: Item }).item;
    expect((await run(reopened.definition)).rows).toEqual(before.rows);
    await prisma.reportDefinition.update({ where: { id: saved.id }, data: { definition: { dataset: "stock_by_location", columns: ["truong_da_bo"] } } });
    const stale = (await (await getRoute(new Request("http://localhost"), ctx(saved.id))).json() as { item: Item }).item;
    expect((await run(stale.definition)).error?.message).toContain("Trường không tồn tại");
  });
});

describe("biểu đồ", () => {
  const run = async (definition: unknown, page = 1, pageSize = 20) => { const response = await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ definition, page, pageSize }) })); return { status: response.status, body: await response.json() as { chart: null | { type: string; axis: { key: string }; value: { key: string }; points: Array<{ label: string; value: number }> }; rows: unknown[] } }; };

  it("trả điểm vẽ của toàn bộ kết quả, không phụ thuộc trang đang xem", async () => {
    const definition = { dataset: "stock_by_location", groupBy: ["medicineName"], summaries: [{ field: "qtyOnHand", fn: "sum" }], orderBy: [{ field: "medicineName", dir: "asc" }], chart: { type: "bar", axis: "medicineName", value: "qtyOnHand_sum" } };
    const paged = await run(definition, 1, 1);
    expect(paged.body.rows.length).toBe(1);
    expect(paged.body.chart).toMatchObject({ type: "bar", axis: { key: "medicineName" }, value: { key: "qtyOnHand_sum" } });
    expect(paged.body.chart!.points).toEqual([{ label: "Alpha", value: 10 }, { label: "Beta", value: 20 }, { label: "Gamma", value: 30 }]);
    expect((await run({ ...definition, chart: undefined })).body.chart).toBeNull();
  });

  it("từ chối biểu đồ sai cột hoặc giá trị không phải số", async () => {
    const base = { dataset: "stock_by_location", columns: ["medicineName", "lotNumber", "qtyOnHand"] };
    expect((await run({ ...base, chart: { type: "pie", axis: "medicineName", value: "qtyOnHand" } })).status).toBe(200);
    expect((await run({ ...base, chart: { type: "pie", axis: "medicineName", value: "lotNumber" } })).status).toBe(400);
    expect((await run({ ...base, chart: { type: "pie", axis: "status", value: "qtyOnHand" } })).status).toBe(400);
    expect((await run({ ...base, chart: { type: "pie", axis: "qtyOnHand", value: "qtyOnHand" } })).status).toBe(400);
    expect((await run({ ...base, chart: { type: "radar", axis: "medicineName", value: "qtyOnHand" } })).status).toBe(400);
  });
});
