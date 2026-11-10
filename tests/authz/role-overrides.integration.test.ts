import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute } from "@/app/api/settings/roles/route";
import { DELETE as resetRoute, PUT as saveRoute } from "@/app/api/settings/roles/[role]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { authorize, effectivePermissions } from "@/server/authz/authorize";
import { getRoleOverrides } from "@/server/authz/role-overrides";
import { ROLE_PERMISSIONS } from "@/server/authz/role-matrix";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
const standalone: EntitlementState = { source: "disabled", entitlement: null };
const mockedDoctor = vi.mocked(getCurrentDoctor);
const ctx = (role: string) => ({ params: Promise.resolve({ role }) });
const put = (role: string, permissions: unknown) => saveRoute(new Request("http://localhost/api/settings/roles/x", { method: "PUT", body: JSON.stringify({ permissions }) }), ctx(role));

beforeEach(async () => {
  process.env.RBAC_MODE = "enforce";
  await resetTestDatabase(prisma);
  const id = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Chủ", passwordHash: "h", isOwner: true } })).id;
  mockedDoctor.mockResolvedValue({ id, username: "d", displayName: "Chủ", sessionId: "s", isOwner: true, roles: [] });
});
afterAll(async () => { delete process.env.RBAC_MODE; await disconnectPrisma(); });

describe("authorize với bản đè vai trò", () => {
  it("bản đè thay hẳn quyền mặc định của vai trò, quyền cơ bản vẫn còn", () => {
    const overrides = { STOREKEEPER: ["stock.view"] as const };
    expect(authorize({ roles: ["STOREKEEPER"] }, "stock.receive", standalone, overrides).allowed).toBe(false);
    expect(authorize({ roles: ["STOREKEEPER"] }, "stock.view", standalone, overrides).allowed).toBe(true);
    expect(effectivePermissions({ roles: ["STOREKEEPER"] }, standalone, overrides)).toEqual(expect.arrayContaining(["org.view", "subscription.view", "stock.view"]));
  });
  it("chủ phòng khám không bị bản đè ảnh hưởng", () => {
    expect(authorize({ isOwner: true, roles: ["STOREKEEPER"] }, "staff.manage", standalone, { STOREKEEPER: [] }).allowed).toBe(true);
  });
});

describe("API chỉnh quyền vai trò", () => {
  it("lưu, đọc lại, và khôi phục mặc định xóa bản đè", async () => {
    const saved = await put("STOREKEEPER", ["stock.view"]);
    expect(saved.status).toBe(200);
    expect(await getRoleOverrides(prisma)).toEqual({ STOREKEEPER: ["stock.view"] });
    const list = await (await listRoute()).json() as { roles: Array<{ role: string; permissions: string[]; customized: boolean }> };
    expect(list.roles.find((item) => item.role === "STOREKEEPER")).toMatchObject({ permissions: ["stock.view"], customized: true });
    expect((await resetRoute(new Request("http://localhost/x", { method: "DELETE" }), ctx("STOREKEEPER"))).status).toBe(200);
    expect(await prisma.rolePermissionOverride.count()).toBe(0);
    expect(await prisma.auditEvent.count({ where: { action: "rbac.role.update" } })).toBe(2);
  });
  it("lưu đúng bằng mặc định thì không giữ bản đè", async () => {
    await put("RECEPTIONIST", ROLE_PERMISSIONS.RECEPTIONIST);
    expect(await prisma.rolePermissionOverride.count()).toBe(0);
  });
  it("từ chối vai trò lạ, quyền lạ", async () => {
    expect((await put("OWNER", [])).status).toBe(404);
    expect((await put("DOCTOR", ["bay.tren.troi"])).status).toBe(400);
  });
  it("người không có staff.manage bị chặn khi ghi", async () => {
    mockedDoctor.mockResolvedValue({ id: randomUUID(), username: "d", displayName: "TK", sessionId: "s", roles: ["STOREKEEPER"] });
    expect((await put("DOCTOR", [])).status).toBe(403);
    expect((await listRoute()).status).toBe(403); // org.view là quyền nền của mọi nhân viên, không đủ để xem danh sách vai trò
  });
});
