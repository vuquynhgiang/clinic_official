import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithRefresh } from "@/app/api-client";

const respond = (status: number) => new Response(null, { status });
afterEach(() => vi.unstubAllGlobals());

describe("fetchWithRefresh", () => {
  it("401 thì làm mới phiên rồi gửi lại đúng một lần", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url === "/api/auth/refresh") return respond(200);
      return respond(calls.filter((call) => call === "/api/x").length === 1 ? 401 : 200);
    }));
    expect((await fetchWithRefresh("/api/x", { method: "POST" })).status).toBe(200);
    expect(calls).toEqual(["/api/x", "/api/auth/refresh", "/api/x"]);
  });
  it("làm mới thất bại thì trả nguyên 401, không gửi lại", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return respond(url === "/api/auth/refresh" ? 401 : 401); }));
    expect((await fetchWithRefresh("/api/x")).status).toBe(401);
    expect(calls).toEqual(["/api/x", "/api/auth/refresh"]);
  });
  it("không phải 401 thì không đụng tới làm mới", async () => {
    const fetchMock = vi.fn(async () => respond(409));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchWithRefresh("/api/x")).status).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
