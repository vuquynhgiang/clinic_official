import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/reports/dashboards/route";
import { DELETE as deleteRoute, PATCH as patchRoute } from "@/app/api/reports/dashboards/[id]/route";
import { PATCH as saveRoute, POST as addRoute } from "@/app/api/reports/dashboards/[id]/widgets/route";
import { DELETE as removeRoute } from "@/app/api/reports/dashboards/[id]/widgets/[widgetId]/route";
import { POST as createSavedRoute } from "@/app/api/reports/saved/route";
import { DELETE as deleteSavedRoute } from "@/app/api/reports/saved/[id]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let owner = ""; let other = "";
const as = (id: string) => mockedDoctor.mockResolvedValue({ id, username: id, displayName: id, sessionId: "s" });
const req = (method: string, body?: unknown) => new Request("http://localhost/api/reports/dashboards", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string, widgetId = "") => ({ params: Promise.resolve({ id, widgetId }) });

type Widget = { id: string; type: string; ref: string | null; kind: string; title: string | null; x: number; y: number; w: number; h: number; name: string | null };
type Dash = { id: string; name: string; datePreset: string | null; widgets: Widget[] };
const list = async () => (await (await listRoute()).json() as { items: Dash[] }).items;
const create = async (body: unknown) => { const response = await createRoute(req("POST", body)); return { status: response.status, id: response.status === 201 ? (await response.json() as { id: string }).id : "" }; };
const add = (id: string, body: unknown) => addRoute(req("POST", body), ctx(id));
const save = (id: string, items: unknown) => saveRoute(req("PATCH", { items }), ctx(id));

beforeEach(async () => {
  await resetTestDatabase(prisma);
  owner = (await prisma.doctorAccount.create({ data: { username: `a-${randomUUID()}`, displayName: "A", passwordHash: "h" } })).id;
  other = (await prisma.doctorAccount.create({ data: { username: `b-${randomUUID()}`, displayName: "B", passwordHash: "h" } })).id;
  as(owner);
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("dashboard báo cáo", () => {
  it("tạo dashboard trống hoặc từ bộ thẻ gợi ý, riêng từng người, đổi tên, đặt mốc thời gian chung, xóa", async () => {
    expect(await list()).toEqual([]);
    const withDefaults = await create({ name: "  Kho  ", withDefaults: true });
    expect(withDefaults.status).toBe(201);
    const blank = await create({ name: "Trống" });
    const dashboards = await list();
    expect(dashboards.map((item) => item.name)).toEqual(["Kho", "Trống"]);
    expect(dashboards[0].widgets).toHaveLength(6);
    expect(dashboards[0].widgets.filter((widget) => widget.ref === "t:stock-expiring").map((widget) => widget.kind).sort()).toEqual(["number", "table"]);
    expect(dashboards[1].widgets).toEqual([]);
    as(other);
    expect(await list()).toEqual([]);
    expect((await patchRoute(req("PATCH", { name: "Hack" }), ctx(withDefaults.id))).status).toBe(404);
    expect((await deleteRoute(req("DELETE"), ctx(withDefaults.id))).status).toBe(404);
    as(owner);
    expect((await patchRoute(req("PATCH", { name: "Kho chính", datePreset: "last_30_days" }), ctx(withDefaults.id))).status).toBe(204);
    expect((await patchRoute(req("PATCH", { datePreset: "custom" }), ctx(withDefaults.id))).status).toBe(400);
    expect((await patchRoute(req("PATCH", { name: "" }), ctx(withDefaults.id))).status).toBe(400);
    expect((await list())[0]).toMatchObject({ name: "Kho chính", datePreset: "last_30_days" });
    expect((await patchRoute(req("PATCH", { datePreset: null }), ctx(withDefaults.id))).status).toBe(204);
    expect((await list())[0].datePreset).toBeNull();
    expect((await deleteRoute(req("DELETE"), ctx(blank.id))).status).toBe(204);
    expect(await list()).toHaveLength(1);
  });

  it("giới hạn số dashboard", async () => {
    for (let index = 0; index < 8; index += 1) expect((await create({ name: `D${index}` })).status).toBe(201);
    expect((await create({ name: "Thừa" })).status).toBe(400);
  });

  it("thêm thẻ báo cáo cùng báo cáo nhiều kiểu, thẻ văn bản; kích thước mặc định theo kiểu; từ chối dữ liệu sai", async () => {
    const { id } = await create({ name: "Thử" });
    expect((await add(id, { type: "report", ref: "t:stock-low", kind: "chart" })).status).toBe(201);
    expect((await add(id, { type: "report", ref: "t:stock-low", kind: "table" })).status).toBe(201);
    expect((await add(id, { type: "text", title: "Ghi chú", body: "Kiểm tra đầu tuần" })).status).toBe(201);
    const widgets = (await list())[0].widgets;
    expect(widgets.map((widget) => [widget.type, widget.kind, widget.w, widget.h])).toEqual(expect.arrayContaining([["report", "chart", 6, 8], ["report", "table", 12, 10], ["text", "auto", 12, 3]]));
    for (const bad of [{ type: "report", ref: "t:khong-co" }, { type: "report", ref: "khong-hop-le" }, { type: "report", ref: `s:${randomUUID()}` }, { type: "report", ref: "t:stock-low", kind: "html" }, { type: "text" }, { type: "text", title: "x".repeat(121) }, { type: "report", ref: "t:stock-low", x: 10, w: 4 }, { type: "khac" }]) {
      expect((await add(id, bad)).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    }
    as(other);
    expect((await add(id, { type: "text", title: "Xâm nhập" })).status).toBe(404);
  });

  it("giới hạn số thẻ mỗi dashboard", async () => {
    const { id } = await create({ name: "Đầy" });
    for (let index = 0; index < 24; index += 1) expect((await add(id, { type: "text", title: `T${index}` })).status).toBe(201);
    expect((await add(id, { type: "text", title: "Thừa" })).status).toBe(400);
  });

  it("lưu bố cục, kiểu hiển thị và nội dung văn bản; từ chối bố cục sai; xóa thẻ", async () => {
    const { id } = await create({ name: "Bố cục" });
    await add(id, { type: "report", ref: "t:stock-low" });
    await add(id, { type: "text", title: "Cũ", body: "a" });
    const widgetsNow = (await list())[0].widgets; // thứ tự khi x/y trùng nhau không cố định, nên tìm theo loại
    const report = widgetsNow.find((widget) => widget.type === "report")!;
    const text = widgetsNow.find((widget) => widget.type === "text")!;
    expect((await save(id, [{ id: report.id, kind: "table", x: 0, y: 0, w: 12, h: 10 }, { id: text.id, kind: "auto", x: 0, y: 10, w: 6, h: 3, title: "Mới", body: "" }])).status).toBe(204);
    const after = (await list())[0].widgets;
    expect(after.find((widget) => widget.id === report.id)).toMatchObject({ kind: "table", w: 12, h: 10 });
    expect(after.find((widget) => widget.id === text.id)).toMatchObject({ title: "Mới", body: null });
    const ok = { id: report.id, kind: "number", x: 0, y: 0, w: 4, h: 4 };
    for (const bad of [{ ...ok, kind: "html" }, { ...ok, x: 10, w: 4 }, { ...ok, w: 0 }, { ...ok, h: 1 }, { ...ok, x: 1.5 }, { ...ok, id: randomUUID() }, { id: text.id, kind: "auto", x: 0, y: 0, w: 4, h: 3, title: "", body: "" }]) {
      expect((await save(id, [bad])).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await save(id, [ok, ok])).status).toBe(400);
    expect((await save(id, "x")).status).toBe(400);
    as(other);
    expect((await save(id, [ok])).status).toBe(404);
    as(owner);
    expect((await list())[0].widgets.find((widget) => widget.id === report.id)?.kind).toBe("table");
    expect((await removeRoute(req("DELETE"), ctx(id, report.id))).status).toBe(204);
    expect((await list())[0].widgets.map((widget) => widget.id)).toEqual([text.id]);
  });

  it("xóa báo cáo đã lưu thì thẻ của nó biến mất khỏi dashboard", async () => {
    const created = await createSavedRoute(new Request("http://localhost/api/reports/saved", { method: "POST", headers: { "Idempotency-Key": randomUUID() }, body: JSON.stringify({ name: "Tồn", definition: { dataset: "stock_by_location", columns: ["medicineName"] } }) }));
    const savedId = (await created.json() as { item: { id: string } }).item.id;
    const { id } = await create({ name: "Gắn" });
    expect((await add(id, { type: "report", ref: `s:${savedId}`, kind: "table" })).status).toBe(201);
    expect((await list())[0].widgets).toHaveLength(1);
    expect((await deleteSavedRoute(req("DELETE"), { params: Promise.resolve({ id: savedId }) })).status).toBe(204);
    expect((await list())[0].widgets).toEqual([]);
    expect(await prisma.reportWidget.count()).toBe(0);
  });
});
