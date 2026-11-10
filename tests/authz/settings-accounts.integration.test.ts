import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listAccounts, POST as createAccount } from "@/app/api/accounts/route";
import { PATCH as patchAccount } from "@/app/api/accounts/[id]/route";
import { POST as resetPassword } from "@/app/api/accounts/[id]/reset-password/route";
import { GET as getSettings, PUT as putSettings } from "@/app/api/settings/route";
import { POST as mobileLogin } from "@/app/api/auth/mobile/login/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const entitlement = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => entitlement.current }));
vi.mock("@/server/entitlement/staff-client", () => ({ fetchEcosystemStaff: async () => ({ source: "disabled" }) }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const withFlags = (flags: Record<string, boolean>) => { entitlement.current = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState; };
const json = (method: string, body?: unknown) => new Request("http://localhost/api/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h", isOwner: true } })).id;
  entitlement.current = { source: "disabled", entitlement: null };
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("tài khoản và cấu hình theo quyền (enforce)", () => {
  it("xem danh sách nhân viên cần staff.view, tạo/khóa/đặt lại mật khẩu cần staff.manage", async () => {
    as(["MANAGER"]);
    expect((await listAccounts()).status).toBe(200);
    expect((await createAccount(json("POST", { username: "nv1", displayName: "NV", password: "mat-khau-dai-12345" }))).status).toBe(201);
    as(["STOREKEEPER"]);
    expect((await listAccounts()).status).toBe(403);
    expect((await createAccount(json("POST", {}))).status).toBe(403);
    expect((await patchAccount(json("PATCH", { active: false }), ctx(randomUUID()))).status).toBe(403);
    expect((await resetPassword(json("POST", { password: "mat-khau-dai-12345" }), ctx(randomUUID()))).status).toBe(403);
    as(["DOCTOR"]);
    expect((await listAccounts()).status).toBe(403);
  });

  it("cấu hình: chỉ ai có quyền nhóm Tổ chức mới xem được (org.view là quyền nền, không đủ); sửa tên cần org.manage, sửa quy trình cần workflow.manage, chỉ chủ có", async () => {
    as(["TECHNICIAN"]);
    expect((await getSettings()).status).toBe(403);
    as(["DOCTOR"]);
    expect((await getSettings()).status).toBe(403);
    as(["MANAGER"]);
    expect((await getSettings()).status).toBe(200);
    expect((await putSettings(json("PUT", { businessName: "Phòng khám X" }))).status).toBe(403);
    expect((await putSettings(json("PUT", { workflow: { preset: "LEAN" } }))).status).toBe(403);
    as(["MANAGER"]);
    expect((await putSettings(json("PUT", { businessName: "Phòng khám X" }))).status).toBe(403); // quản lý không có org.manage
    as([], true);
    expect((await putSettings(json("PUT", { businessName: "Phòng khám X", workflow: { preset: "LEAN" } }))).status).toBe(200);
    expect(await prisma.tenantSettings.count()).toBe(1);
  });
});

describe("app mobile theo cờ ALLOW_MOBILE", () => {
  it("cờ tắt thì không cấp phiên cho app; bật hoặc không nhắc tới cờ thì đi tiếp tới xác thực", async () => {
    const login = () => mobileLogin(json("POST", { username: "khong-co", password: "x" }));
    withFlags({ ALLOW_MOBILE: false });
    const blocked = await login();
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    withFlags({ ALLOW_MOBILE: true });
    expect((await login()).status).toBe(401); // qua cổng cờ, thất bại vì sai tài khoản
    withFlags({});
    expect((await login()).status).toBe(401);
  });
});
