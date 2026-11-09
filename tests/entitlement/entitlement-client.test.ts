import { describe, expect, it, vi } from "vitest";
import { createEntitlementClient } from "@/server/entitlement/entitlement-client";

const payload = {
  tenantId: "71111111-1111-4111-8111-111111111111",
  businessType: "CLINIC",
  status: "ACTIVE",
  validUntil: "2027-01-01",
  flags: { ALLOW_ASSISTANT: true },
  quotas: { max_users: 10 },
  issuedAt: "2026-11-09T03:00:00.000Z",
  ttlSeconds: 300,
};
const ok = (body: unknown = payload) => new Response(JSON.stringify(body), { status: 200 });

function setup(responses: (() => Response | Promise<Response>)[]) {
  let time = new Date("2026-11-09T03:00:00Z");
  const fetchFn = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return next();
  });
  const client = createEntitlementClient({ baseUrl: "http://ecosystem.test", serviceKey: "thc_secret", fetchFn: fetchFn as unknown as typeof fetch, now: () => time });
  return { client, fetchFn, advance: (ms: number) => { time = new Date(time.getTime() + ms); } };
}

describe("entitlement client", () => {
  it("lấy entitlement mới, gửi khóa dịch vụ qua header và cache trong TTL", async () => {
    const { client, fetchFn, advance } = setup([() => ok()]);
    const first = await client.get();
    expect(first).toMatchObject({ source: "live", entitlement: { status: "ACTIVE", businessType: "CLINIC" } });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("http://ecosystem.test/entitlement");
    expect((init.headers as Record<string, string>)["x-service-key"]).toBe("thc_secret");
    advance(299_000);
    await client.get();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("quá TTL thì gọi lại và lấy trạng thái mới", async () => {
    const { client, fetchFn, advance } = setup([() => ok(), () => ok({ ...payload, status: "SUSPENDED" })]);
    await client.get();
    advance(301_000);
    expect(await client.get()).toMatchObject({ source: "live", entitlement: { status: "SUSPENDED" } });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("không gọi được thì dùng bản gần nhất kể cả khi quá TTL, không tự khóa", async () => {
    const { client, advance } = setup([() => ok(), () => { throw new Error("network down"); }]);
    await client.get();
    advance(3_600_000);
    const state = await client.get();
    expect(state).toMatchObject({ source: "stale", entitlement: { status: "ACTIVE" } });
  });

  it("chưa từng lấy được thì trả unknown, không ném lỗi", async () => {
    const { client } = setup([() => new Response("boom", { status: 500 })]);
    expect(await client.get()).toEqual({ source: "unknown", entitlement: null });
  });

  it("khóa sai (401) hoặc phản hồi sai hợp đồng được coi là lỗi, không tin dữ liệu", async () => {
    const wrongKey = setup([() => new Response("{}", { status: 401 })]);
    expect((await wrongKey.client.get()).source).toBe("unknown");
    const badShape = setup([() => ok({ ...payload, status: "WEIRD" })]);
    expect((await badShape.client.get()).source).toBe("unknown");
  });

  it("sau một lần lỗi thì không gọi lại trong 30 giây (không bắt trang chờ timeout), rồi thử lại", async () => {
    const { client, fetchFn, advance } = setup([() => { throw new Error("down"); }, () => ok()]);
    expect((await client.get()).source).toBe("unknown");
    advance(10_000);
    expect((await client.get()).source).toBe("unknown");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    advance(21_000);
    expect((await client.get()).source).toBe("live");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("nhiều request đồng thời chỉ gây một lần gọi", async () => {
    const { client, fetchFn } = setup([() => ok()]);
    await Promise.all([client.get(), client.get(), client.get()]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("không ghi khóa dịch vụ vào log lỗi", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = setup([() => { throw new Error("network down"); }]);
    await client.get();
    expect(JSON.stringify(spy.mock.calls)).not.toContain("thc_secret");
    spy.mockRestore();
  });
});
