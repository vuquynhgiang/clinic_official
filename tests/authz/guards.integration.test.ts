import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as sessionRoute } from "@/app/api/auth/session/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { requirePagePermission, withPermission } from "@/server/authz/guards";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const entitlement = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => entitlement.current }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const withFlags = (flags: Record<string, boolean>) => { entitlement.current = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState; };
const req = (method = "POST", path = "/api/inventory/receipts") => new Request(`http://localhost${path}`, { method });
const ok = async () => Response.json({ ran: true });
const handler = vi.fn(ok);
const guarded = withPermission("stock.receive", async (doctor, request) => { await handler(); return Response.json({ ran: true, by: doctor.id, method: request.method }); });

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h" } })).id;
  entitlement.current = { source: "disabled", entitlement: null };
  handler.mockClear();
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("withPermission", () => {
  it("chưa đăng nhập thì 401 ở mọi chế độ", async () => {
    mockedDoctor.mockResolvedValue(null);
    for (const mode of ["off", "shadow", "enforce"]) { vi.stubEnv("RBAC_MODE", mode); expect((await guarded(req())).status).toBe(401); }
    expect(handler).not.toHaveBeenCalled();
  });

  it("enforce: đủ quyền thì chạy; thiếu vai trò thì 403 FORBIDDEN và thao tác ghi bị audit; đọc không audit", async () => {
    as(["STOREKEEPER"]);
    expect((await guarded(req())).status).toBe(200);
    as(["DOCTOR"]);
    const denied = await guarded(req());
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("FORBIDDEN");
    expect(handler).toHaveBeenCalledTimes(1);
    const audits = await prisma.auditEvent.findMany({ where: { action: "rbac.denied" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: doctorId, objectType: "route" });
    expect(audits[0].metadata).toMatchObject({ permission: "stock.receive", reason: "DENIED_ROLE", method: "POST" });
    expect((await guarded(req("GET"))).status).toBe(403);
    expect(await prisma.auditEvent.count({ where: { action: "rbac.denied" } })).toBe(1);
  });

  it("enforce: vai trò có quyền nhưng gói tắt cờ thì 403 ERR_PLAN_UPGRADE_REQUIRED", async () => {
    as(["STOREKEEPER"]);
    withFlags({ ALLOW_INVENTORY: false });
    const denied = await guarded(req());
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
  });

  it("chủ phòng khám và tài khoản cũ (isOwner) qua mọi cổng; người chưa gán vai trò chỉ có quyền cơ bản", async () => {
    as([], true);
    expect((await guarded(req())).status).toBe(200);
    as([]);
    expect((await guarded(req())).status).toBe(403);
    mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s" }); // chỗ giả lập không khai báo vai trò
    expect((await guarded(req())).status).toBe(403);
  });

  it("off: không tính gì, cho qua kể cả thiếu quyền; shadow: cho qua nhưng ghi log rbac_would_deny", async () => {
    as(["DOCTOR"]);
    vi.stubEnv("RBAC_MODE", "off");
    expect((await guarded(req())).status).toBe(200);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("RBAC_MODE", "shadow");
    expect((await guarded(req())).status).toBe(200);
    expect(warn).toHaveBeenCalledWith("rbac_would_deny", expect.objectContaining({ permission: "stock.receive", reason: "DENIED_ROLE", doctorId }));
    as(["STOREKEEPER"]);
    warn.mockClear();
    expect((await guarded(req())).status).toBe(200);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(await prisma.auditEvent.count({ where: { action: "rbac.denied" } })).toBe(0);
  });
});

describe("requirePagePermission", () => {
  it("đủ quyền trả người dùng, chưa đăng nhập trả null, thiếu quyền chuyển tới /forbidden", async () => {
    as(["STOREKEEPER"]);
    expect((await requirePagePermission("stock.view"))?.id).toBe(doctorId);
    await expect(requirePagePermission("report.manage")).rejects.toThrow("REDIRECT:/forbidden");
    mockedDoctor.mockResolvedValue(null);
    expect(await requirePagePermission("stock.view")).toBeNull();
    as(["DOCTOR"]);
    vi.stubEnv("RBAC_MODE", "off");
    expect((await requirePagePermission("report.manage"))?.id).toBe(doctorId);
  });
});

describe("GET /api/auth/session", () => {
  it("trả vai trò, cờ chủ và quyền hiệu lực kèm chế độ RBAC", async () => {
    as(["DOCTOR"]);
    const body = await (await sessionRoute()).json();
    expect(body).toMatchObject({ authenticated: true, doctor: { isOwner: false, roles: ["DOCTOR"] }, rbac: { mode: "enforce", enforced: true } });
    expect(body.rbac.permissions).toEqual(expect.arrayContaining(["visit.write", "org.view"]));
    expect(body.rbac.permissions).not.toContain("stock.view");
    vi.stubEnv("RBAC_MODE", "off");
    expect((await (await sessionRoute()).json()).rbac).toMatchObject({ mode: "off", enforced: false });
    mockedDoctor.mockResolvedValue(null);
    expect((await sessionRoute()).status).toBe(401);
  });
});
