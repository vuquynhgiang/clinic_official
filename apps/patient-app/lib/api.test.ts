import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./api";
import { memoryStore } from "./kv";

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const tokens = (n: number, expiresIn = 900) => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, expiresIn });

function setup(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ path: string; auth: string | null; body: unknown }> = [];
  let clock = 1_000_000;
  const fetchFn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push({ path, auth: (init.headers as Record<string, string>).authorization ?? null, body: init.body ? JSON.parse(String(init.body)) : null });
    return handler(path, init);
  }) as unknown as typeof fetch;
  const store = memoryStore();
  const onSessionLost = vi.fn();
  const client = createApiClient({ baseUrl: "http://api.test/", store, fetchFn, now: () => clock, onSessionLost, deviceLabel: "iPhone" });
  return { client, store, calls, onSessionLost, advance: (ms: number) => { clock += ms; } };
}

describe("client patient-api", () => {
  it("đăng nhập lưu refresh token và gắn access token vào các request sau", async () => {
    const { client, store, calls } = setup((path) => (path === "/patient/auth/verify-otp" ? json(200, { ...tokens(1), isNew: true, account: { id: "a", phone: "+84901234567" } }) : json(200, { items: [] })));
    await client.verifyOtp("0901234567", "123456");
    expect(await store.get("thhealth.refresh-token")).toBe("refresh-1");
    expect(calls[0].body).toEqual({ phone: "0901234567", code: "123456", deviceLabel: "iPhone" });
    await client.request("/patient/profiles");
    expect(calls[1]).toMatchObject({ path: "/patient/profiles", auth: "Bearer access-1" });
  });

  it("access token sắp hết hạn thì làm mới trước khi gọi; refresh token mới được lưu (xoay vòng)", async () => {
    const { client, store, calls, advance } = setup((path) => {
      if (path === "/patient/auth/verify-otp") return json(200, { ...tokens(1, 60), isNew: false, account: { id: "a", phone: "x" } });
      if (path === "/patient/auth/refresh") return json(200, tokens(2));
      return json(200, { ok: true });
    });
    await client.verifyOtp("0901234567", "123456");
    advance(40_000); // còn 20 giây < ngưỡng 30 giây
    await client.request("/patient/profiles");
    expect(calls.map((c) => c.path)).toEqual(["/patient/auth/verify-otp", "/patient/auth/refresh", "/patient/profiles"]);
    expect(calls[1].body).toMatchObject({ refreshToken: "refresh-1" });
    expect(calls[2].auth).toBe("Bearer access-2");
    expect(await store.get("thhealth.refresh-token")).toBe("refresh-2");
  });

  it("gặp 401 thì làm mới đúng một lần rồi thử lại; nhiều request cùng lúc dùng chung một lần làm mới", async () => {
    let expired = true;
    const { client, calls } = setup((path, init) => {
      if (path === "/patient/auth/verify-otp") return json(200, { ...tokens(1), isNew: false, account: { id: "a", phone: "x" } });
      if (path === "/patient/auth/refresh") { expired = false; return json(200, tokens(2)); }
      const auth = (init.headers as Record<string, string>).authorization;
      return expired && auth === "Bearer access-1" ? json(401) : json(200, { ok: true });
    });
    await client.verifyOtp("0901234567", "123456");
    const results = await Promise.all([client.request("/a"), client.request("/b"), client.request("/c")]);
    expect(results).toHaveLength(3);
    expect(calls.filter((c) => c.path === "/patient/auth/refresh")).toHaveLength(1);
  });

  it("làm mới bị từ chối (401) thì xóa phiên, báo mất phiên và ném 401", async () => {
    const { client, store, onSessionLost } = setup((path) => {
      if (path === "/patient/auth/verify-otp") return json(200, { ...tokens(1), isNew: false, account: { id: "a", phone: "x" } });
      return json(401);
    });
    await client.verifyOtp("0901234567", "123456");
    await expect(client.request("/patient/profiles")).rejects.toMatchObject({ status: 401 });
    expect(await store.get("thhealth.refresh-token")).toBeNull();
    expect(onSessionLost).toHaveBeenCalledTimes(1);
  });

  it("khôi phục phiên: không có token thì false; còn token hợp lệ thì true; token bị thu hồi thì false và xóa", async () => {
    const none = setup(() => json(200));
    expect(await none.client.restore()).toBe(false);
    const ok = setup((path) => (path === "/patient/auth/refresh" ? json(200, tokens(3)) : json(200)));
    await ok.store.set("thhealth.refresh-token", "refresh-old");
    expect(await ok.client.restore()).toBe(true);
    expect(await ok.store.get("thhealth.refresh-token")).toBe("refresh-3");
    const revoked = setup(() => json(401));
    await revoked.store.set("thhealth.refresh-token", "refresh-old");
    expect(await revoked.client.restore()).toBe(false);
    expect(await revoked.store.get("thhealth.refresh-token")).toBeNull();
  });

  it("mất mạng khi khôi phục thì giữ phiên (vẫn vào app), không xóa token", async () => {
    const down = setup(() => { throw new TypeError("network"); });
    await down.store.set("thhealth.refresh-token", "refresh-old");
    expect(await down.client.restore()).toBe(true);
    expect(await down.store.get("thhealth.refresh-token")).toBe("refresh-old");
  });

  it("lỗi từ máy chủ có mã và thông báo; mất mạng thành lỗi NETWORK; 429 mang số giây chờ", async () => {
    const limited = setup(() => json(429, { error: { code: "RATE_LIMITED", message: "Vui lòng đợi.", retryAfterSeconds: 42 } }));
    const error = await limited.client.requestOtp("0901234567").catch((e: ApiError) => e);
    expect(error).toMatchObject({ status: 429, code: "RATE_LIMITED", message: "Vui lòng đợi.", retryAfterSeconds: 42 });
    const offline = setup(() => { throw new TypeError("network"); });
    expect(await offline.client.requestOtp("0901234567").catch((e: ApiError) => e)).toMatchObject({ status: 0, code: "NETWORK" });
  });

  it("đăng xuất gọi máy chủ và xóa token cục bộ kể cả khi mất mạng", async () => {
    const a = setup((path) => (path === "/patient/auth/verify-otp" ? json(200, { ...tokens(1), isNew: false, account: { id: "a", phone: "x" } }) : json(200, { ok: true })));
    await a.client.verifyOtp("0901234567", "123456");
    await a.client.logout();
    expect(a.calls.at(-1)).toMatchObject({ path: "/patient/auth/logout", body: { refreshToken: "refresh-1" } });
    expect(await a.store.get("thhealth.refresh-token")).toBeNull();
    const b = setup(() => { throw new TypeError("network"); });
    await b.store.set("thhealth.refresh-token", "refresh-x");
    await b.client.logout();
    expect(await b.store.get("thhealth.refresh-token")).toBeNull();
  });
});
