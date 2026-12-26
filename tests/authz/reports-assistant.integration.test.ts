import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as datasetsRoute } from "@/app/api/reports/datasets/route";
import { POST as runRoute } from "@/app/api/reports/run/route";
import { POST as saveRoute } from "@/app/api/reports/saved/route";
import { POST as createDashboardRoute } from "@/app/api/reports/dashboards/route";
import { GET as suggestionsRoute } from "@/app/api/assistant/suggestions/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { runTool } from "@/server/assistant/application/tool-runner";
import { findTool } from "@/server/assistant/application/tools";
import { assistantActorFor } from "@/server/authz/assistant-actor";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const entitlement = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => entitlement.current }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const doctorOf = (roles: string[], isOwner = false) => ({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue(doctorOf(roles, isOwner));
const withFlags = (flags: Record<string, boolean>) => { entitlement.current = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState; };

const STOCK_REPORT = { dataset: "stock_by_location", columns: ["medicineName", "qtyOnHand"] };
const PATIENT_REPORT = { dataset: "patients", columns: ["fullName"] };
const post = (handler: (request: Request) => Promise<Response>, path: string, body: unknown, headers: Record<string, string> = {}) => handler(new Request(`http://localhost/api/${path}`, { method: "POST", body: JSON.stringify(body), headers }));
const run = (definition: unknown) => post(runRoute, "reports/run", { definition, page: 1, pageSize: 5 });

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h" } })).id;
  entitlement.current = { source: "disabled", entitlement: null };
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("báo cáo theo quyền (enforce)", () => {
  it("dataset kho cần dataset.inventory, dataset lâm sàng cần dataset.clinical; không có report.view thì không chạy gì", async () => {
    as(["STOREKEEPER"]);
    expect((await run(STOCK_REPORT)).status).toBe(200);
    expect((await run(PATIENT_REPORT)).status).toBe(403);
    as(["MANAGER"]);
    expect((await run(STOCK_REPORT)).status).toBe(200);
    expect((await run(PATIENT_REPORT)).status).toBe(200);
    as(["DOCTOR"]);
    expect((await run(STOCK_REPORT)).status).toBe(403);
    as(["PHARMACIST"]);
    expect((await run(PATIENT_REPORT)).status).toBe(403);
    as([], true);
    expect((await run(PATIENT_REPORT)).status).toBe(200);
  });

  it("danh mục dataset chỉ liệt kê nguồn được dùng", async () => {
    const keys = async () => ((await (await datasetsRoute()).json()) as { datasets: Array<{ key: string }> }).datasets.map((dataset) => dataset.key);
    as(["STOREKEEPER"]);
    expect(await keys()).toEqual(expect.arrayContaining(["stock_by_location", "medicine_stock"]));
    expect(await keys()).not.toContain("patients");
    as(["MANAGER"]);
    expect(await keys()).toEqual(expect.arrayContaining(["stock_by_location", "patients", "visits"]));
    as(["RECEPTIONIST"]);
    expect((await datasetsRoute()).status).toBe(403);
  });

  it("D58: gói tắt ALLOW_INVENTORY vẫn chạy được báo cáo kho (xem dữ liệu cũ); người không có quyền kho vẫn bị chặn", async () => {
    withFlags({ ALLOW_INVENTORY: false });
    as(["STOREKEEPER"]);
    expect((await run(STOCK_REPORT)).status).toBe(200);
    as(["DOCTOR"]);
    expect((await run(STOCK_REPORT)).status).toBe(403);
    as(["MANAGER"]);
    expect((await run(PATIENT_REPORT)).status).toBe(200);
  });

  it("lưu báo cáo và dashboard cần report.create; chia sẻ cần report.manage", async () => {
    const save = (body: unknown) => post(saveRoute, "reports/saved", body, { "Idempotency-Key": randomUUID() });
    as(["STOREKEEPER"]);
    expect((await save({ name: "Tồn", definition: STOCK_REPORT })).status).toBe(403);
    expect((await post(createDashboardRoute, "reports/dashboards", { name: "Kho" })).status).toBe(403);
    as(["MANAGER"]);
    expect((await save({ name: "Tồn", definition: STOCK_REPORT })).status).toBe(201);
    expect((await save({ name: "Chung", definition: STOCK_REPORT, shared: true })).status).toBe(403);
    expect((await post(createDashboardRoute, "reports/dashboards", { name: "Kho" })).status).toBe(201);
    as([], true);
    expect((await save({ name: "Chung", definition: STOCK_REPORT, shared: true })).status).toBe(201);
  });

  it("chế độ off và shadow không đổi hành vi (shadow chỉ ghi log)", async () => {
    as(["DOCTOR"]);
    vi.stubEnv("RBAC_MODE", "off");
    expect((await run(PATIENT_REPORT)).status).toBe(200);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("RBAC_MODE", "shadow");
    expect((await run(STOCK_REPORT)).status).toBe(200);
    expect(warn).toHaveBeenCalledWith("rbac_would_deny", expect.objectContaining({ where: "report" }));
    warn.mockRestore();
  });
});

describe("Trợ lý AI theo quyền của người chat (enforce)", () => {
  it("quyền công cụ suy ra từ vai trò: thủ kho đủ, dược sĩ chỉ đọc kho và báo cáo, bác sĩ không có quyền kho", async () => {
    const perms = async (roles: string[], isOwner = false) => [...(await assistantActorFor(doctorOf(roles, isOwner))).permissions].sort();
    expect(await perms(["STOREKEEPER"])).toEqual(["document.confirm", "draft.confirm", "issue.draft.create", "receipt.draft.create", "report.read", "stock.cost.read", "stock.read"]);
    expect(await perms(["PHARMACIST"])).toEqual(["report.read", "stock.read"]);
    expect(await perms(["DOCTOR"])).toEqual([]);
    expect((await perms([], true)).length).toBe(7);
    vi.stubEnv("RBAC_MODE", "off");
    expect((await perms(["DOCTOR"])).length).toBe(7); // chưa bật enforce: giữ hành vi cũ
  });

  it("công cụ bị từ chối khi thiếu quyền nghiệp vụ; báo cáo trong chat dùng dataset theo quyền", async () => {
    const ctx = async (roles: string[]) => ({ actor: await assistantActorFor(doctorOf(roles)), prisma, now: new Date() });
    const denied = await runTool(findTool("tra_ton"), "tra_ton", {}, await ctx(["DOCTOR"]));
    expect(denied.status).toBe("denied");
    expect((await runTool(findTool("tra_ton"), "tra_ton", {}, await ctx(["PHARMACIST"]))).status).toBe("ok");
    const clinical = JSON.stringify({ ...PATIENT_REPORT });
    const asStorekeeper = await runTool(findTool("chay_bao_cao_dong"), "chay_bao_cao_dong", { definition_json: clinical }, await ctx(["STOREKEEPER"]));
    expect(asStorekeeper.status).toBe("error"); // lỗi nghiệp vụ trả lại cho mô hình, không chạy báo cáo
    expect(asStorekeeper.status === "error" && asStorekeeper.message).toContain("quyền");
    const asManager = await runTool(findTool("chay_bao_cao_dong"), "chay_bao_cao_dong", { definition_json: clinical }, await ctx(["MANAGER"]));
    expect(asManager.status).toBe("ok");
  });

  it("route trợ lý cần assistant.use: lễ tân bị chặn, bác sĩ vào được; gói tắt cờ thì ERR_PLAN_UPGRADE_REQUIRED", async () => {
    as(["RECEPTIONIST"]);
    expect((await suggestionsRoute()).status).toBe(403);
    as(["DOCTOR"]);
    expect((await suggestionsRoute()).status).toBe(200);
    withFlags({ ALLOW_ASSISTANT: false });
    const blocked = await suggestionsRoute();
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
  });
});
