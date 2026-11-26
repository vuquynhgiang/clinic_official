import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as startRoute } from "@/app/api/auth/sso/start/route";
import { GET as callbackRoute } from "@/app/api/auth/sso/callback/route";
import { POST as mobileSsoRoute } from "@/app/api/auth/mobile/sso/route";
import { getAuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { SSO_STATE_COOKIE } from "@/server/auth/application/sso-login";
import { SESSION_COOKIE } from "@/server/auth/domain/session";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const mocks = vi.hoisted(() => ({ entitlement: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => mocks.entitlement }));

const prisma = getPrismaClient();
const ORIGIN = "http://pk-a.localhost:3020";
const CALLBACK = `${ORIGIN}/api/auth/sso/callback`;
const TENANT = randomUUID();
const ENV = { ECOSYSTEM_URL: "http://eco-api.test", ECOSYSTEM_PORTAL_URL: "http://eco-web.test", ECOSYSTEM_SERVICE_KEY: "service-key-of-pk-a-000000" };
const saved: Record<string, string | undefined> = {};

const entitled = (max?: number) => {
  mocks.entitlement = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: TENANT, businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags: {}, quotas: max === undefined ? {} : { max_users: max }, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState;
};
const identity = (over: Record<string, unknown> = {}) => ({ tenant_user_id: randomUUID(), tenant_id: TENANT, email: "bac.si.an@clinic.vn", is_owner: false, roles: ["DOCTOR"], ...over });
const ecosystemReturns = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const start = () => startRoute(new Request(`${ORIGIN}/api/auth/sso/start`, { headers: { host: "pk-a.localhost:3020" } }));
const callback = (query: string, cookie?: string) =>
  callbackRoute(new Request(`${ORIGIN}/api/auth/sso/callback?${query}`, { headers: { host: "pk-a.localhost:3020", ...(cookie ? { cookie } : {}) } }));
const setCookies = (response: Response) => response.headers.getSetCookie();
const sessionTokenOf = (response: Response) => setCookies(response).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(";")[0].split("=")[1];
/** A round trip that already passed `/start`: same state in the URL and in the cookie. */
const callbackWithState = (code = "code-from-ecosystem-123") => callback(`code=${code}&state=s123`, `${SSO_STATE_COOKIE}=s123`);
const audits = async (action: string) => prisma.auditEvent.findMany({ where: { action } });

beforeEach(async () => {
  for (const k of Object.keys(ENV)) saved[k] = process.env[k];
  Object.assign(process.env, ENV);
  await resetTestDatabase(prisma);
  await prisma.doctorAccount.deleteMany();
  entitled();
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("đăng nhập một lần (SSO) từ Ecosystem", () => {
  it("bắt đầu: chuyển sang trang xác thực của Ecosystem với đúng phòng khám, địa chỉ nhận mã và state; state lưu cookie HttpOnly", async () => {
    const response = await start();
    expect(response.status).toBe(303);
    const target = new URL(response.headers.get("location")!);
    expect(`${target.origin}${target.pathname}`).toBe("http://eco-web.test/sso/authorize");
    expect(target.searchParams.get("tenant_id")).toBe(TENANT);
    expect(target.searchParams.get("redirect_uri")).toBe(CALLBACK);
    const state = target.searchParams.get("state")!;
    expect(state.length).toBeGreaterThanOrEqual(32);
    const cookie = setCookies(response).find((c) => c.startsWith(`${SSO_STATE_COOKIE}=`))!;
    expect(cookie).toContain(`${SSO_STATE_COOKIE}=${state}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Path=/api/auth/sso");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("chưa nối Ecosystem, hoặc chưa lấy được entitlement: quay về trang đăng nhập với mã lỗi", async () => {
    delete process.env.ECOSYSTEM_PORTAL_URL;
    expect((await start()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=not_configured`);
    process.env.ECOSYSTEM_PORTAL_URL = ENV.ECOSYSTEM_PORTAL_URL;
    mocks.entitlement = { source: "unknown", entitlement: null };
    expect((await start()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=unavailable`);
  });

  it("state thiếu hoặc không khớp cookie: từ chối, không gọi Ecosystem, không tạo phiên", async () => {
    const fetchMock = ecosystemReturns(identity());
    for (const response of [await callback("code=abc&state=s123"), await callback("code=abc&state=s123", `${SSO_STATE_COOKIE}=khac`), await callback("state=s123", `${SSO_STATE_COOKIE}=s123`)]) {
      expect(response.headers.get("location")).toBe(`${ORIGIN}/login?sso_error=state`);
      expect(sessionTokenOf(response)).toBeUndefined();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prisma.authSession.count()).toBe(0);
  });

  it("lần đầu vào: đổi mã bằng khóa dịch vụ, tạo tài khoản liên kết (vai trò theo Ecosystem, không có mật khẩu dùng được) và đăng nhập", async () => {
    const who = identity();
    const fetchMock = ecosystemReturns(who);
    const response = await callbackWithState();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/`);
    expect(setCookies(response).some((c) => c.startsWith(`${SSO_STATE_COOKIE}=;`))).toBe(true); // state dùng một lần

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://eco-api.test/sso/token");
    expect((init.headers as Record<string, string>)["x-service-key"]).toBe(ENV.ECOSYSTEM_SERVICE_KEY);
    expect(JSON.parse(init.body as string)).toEqual({ code: "code-from-ecosystem-123", redirect_uri: CALLBACK });

    const account = await prisma.doctorAccount.findFirstOrThrow({ where: { externalSubject: who.tenant_user_id } });
    expect(account).toMatchObject({ username: "bac.si.an", roles: ["DOCTOR"], isOwner: false, active: true });
    const doctor = await getAuthenticatedDoctor(prisma, sessionTokenOf(response)!);
    expect(doctor?.id).toBe(account.id);
    expect(await audits("account.create_by_sso")).toHaveLength(1);
    expect(await audits("AUTH_SSO_LOGIN_SUCCEEDED")).toHaveLength(1);
  });

  it("đã có tài khoản liên kết: dùng lại, cập nhật vai trò theo Ecosystem; trùng tên đăng nhập thì thêm số", async () => {
    await prisma.doctorAccount.create({ data: { username: "bac.si.an", displayName: "Người khác", passwordHash: "x" } });
    const who = identity();
    ecosystemReturns(who);
    await callbackWithState();
    const created = await prisma.doctorAccount.findFirstOrThrow({ where: { externalSubject: who.tenant_user_id } });
    expect(created.username).toBe("bac.si.an2");

    ecosystemReturns({ ...who, roles: ["DOCTOR", "CASHIER", "NOT_A_ROLE"], is_owner: true });
    const again = await callbackWithState("code-2-from-ecosystem");
    expect(again.headers.get("location")).toBe(`${ORIGIN}/`);
    expect(await prisma.doctorAccount.count({ where: { externalSubject: who.tenant_user_id } })).toBe(1);
    expect(await prisma.doctorAccount.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ roles: ["DOCTOR", "CASHIER"], isOwner: true });
  });

  it("từ chối: tài khoản đã khóa ở phòng khám này, hết hạn ngạch, thành viên của phòng khám khác", async () => {
    const locked = identity();
    await prisma.doctorAccount.create({ data: { username: "da-khoa", displayName: "x", passwordHash: "x", externalSubject: locked.tenant_user_id, active: false } });
    ecosystemReturns(locked);
    expect((await callbackWithState()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=locked`);

    entitled(1); // hạn ngạch 1 tài khoản đang hoạt động (tài khoản đã khóa không tính), nên thêm một tài khoản cho đầy
    await prisma.doctorAccount.create({ data: { username: "chu", displayName: "Chủ", passwordHash: "x" } });
    ecosystemReturns(identity());
    expect((await callbackWithState()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=quota`);

    entitled();
    ecosystemReturns(identity({ tenant_id: randomUUID() }));
    expect((await callbackWithState()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=denied`);
    expect(await prisma.authSession.count()).toBe(0);
    expect((await audits("AUTH_SSO_REJECTED")).map((a) => (a.metadata as { reason: string }).reason).sort()).toEqual(["locked", "other_clinic", "quota"]);
  });

  it("Ecosystem từ chối mã (đã dùng, hết hạn, của phòng khám khác) hoặc không trả lời: không tạo phiên", async () => {
    ecosystemReturns({ code: "ERR_SSO_INVALID_GRANT" }, 401);
    expect((await callbackWithState()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=denied`);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    expect((await callbackWithState()).headers.get("location")).toBe(`${ORIGIN}/login?sso_error=unavailable`);
    expect(await prisma.authSession.count()).toBe(0);
    expect(await prisma.doctorAccount.count()).toBe(0);
  });

  describe("app mobile (PKCE)", () => {
    const VERIFIER = "v".repeat(43);
    const mobile = (body: unknown) =>
      mobileSsoRoute(new Request(`${ORIGIN}/api/auth/mobile/sso`, { method: "POST", headers: { host: "pk-a.localhost:3020", "content-type": "application/json" }, body: JSON.stringify(body) }));

    it("đổi mã kèm codeVerifier, trả token như đăng nhập mobile; token dùng được", async () => {
      const who = identity();
      const fetchMock = ecosystemReturns(who);
      const response = await mobile({ code: "code-from-ecosystem-123", codeVerifier: VERIFIER });
      expect(response.status).toBe(200);
      const body = await response.json() as { accessToken: string; refreshToken: string; user: { displayName: string } };
      expect(body.user.displayName).toBe(who.email);
      expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ code: "code-from-ecosystem-123", redirect_uri: CALLBACK, code_verifier: VERIFIER });
      const doctor = await getAuthenticatedDoctor(prisma, body.accessToken);
      expect(doctor?.id).toBe((await prisma.doctorAccount.findFirstOrThrow({ where: { externalSubject: who.tenant_user_id } })).id);
    });

    it("thiếu codeVerifier: 400, không gọi Ecosystem; Ecosystem từ chối: 401; gói không có app mobile: 403", async () => {
      const fetchMock = ecosystemReturns(identity());
      expect((await mobile({ code: "code-from-ecosystem-123" })).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
      ecosystemReturns({ code: "ERR_SSO_INVALID_GRANT" }, 401);
      const denied = await mobile({ code: "code-from-ecosystem-123", codeVerifier: VERIFIER });
      expect([denied.status, (await denied.json() as { error: { code: string } }).error.code]).toEqual([401, "SSO_DENIED"]);
      mocks.entitlement = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: TENANT, businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags: { ALLOW_MOBILE: false }, quotas: {}, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState;
      expect((await mobile({ code: "code-from-ecosystem-123", codeVerifier: VERIFIER })).status).toBe(403);
      expect(await prisma.authSession.count()).toBe(0);
    });
  });
});
