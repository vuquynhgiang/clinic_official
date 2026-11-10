import { afterEach, describe, expect, it, vi } from "vitest";
import { createEcosystemReader, EcosystemBranchesSchema, EcosystemRolesSchema, EcosystemStaffSchema, fetchEcosystemBranches, fetchEcosystemRoles, fetchEcosystemStaff } from "@/server/entitlement/staff-client";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const member = { id: "5f0e0a52-6c43-4c1a-9a36-8f6c1c7f6a10", email: "nv@x.vn", status: "ACTIVE", isOwner: false, roles: ["DOCTOR"] };

afterEach(() => vi.restoreAllMocks());

describe("đọc dữ liệu tham chiếu từ Ecosystem", () => {
  it("gửi khóa dịch vụ trong header, kiểm tra dữ liệu theo schema, branchIds mặc định rỗng", async () => {
    const fetchFn = vi.fn(async () => json({ items: [member] }));
    const reader = createEcosystemReader({ baseUrl: "http://eco.local", serviceKey: "khoa-bi-mat", fetchFn: fetchFn as unknown as typeof fetch });
    const result = await reader.read("/entitlement/staff", EcosystemStaffSchema);
    expect(result).toEqual({ source: "ok", data: { items: [{ ...member, branchIds: [] }] } });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("http://eco.local/entitlement/staff");
    expect((init.headers as Record<string, string>)["x-service-key"]).toBe("khoa-bi-mat");
  });

  it("lỗi HTTP, dữ liệu sai hợp đồng hoặc mất kết nối đều thành unavailable và không log khóa", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const make = (fetchFn: unknown) => createEcosystemReader({ baseUrl: "http://eco.local", serviceKey: "khoa-bi-mat", fetchFn: fetchFn as typeof fetch });
    expect(await make(async () => json({}, 401)).read("/entitlement/branches", EcosystemBranchesSchema)).toEqual({ source: "unavailable" });
    expect(await make(async () => json({ items: [{ id: "khong-phai-uuid" }] })).read("/entitlement/branches", EcosystemBranchesSchema)).toEqual({ source: "unavailable" });
    expect(await make(async () => { throw new Error("ECONNREFUSED"); }).read("/entitlement/roles", EcosystemRolesSchema)).toEqual({ source: "unavailable" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("khoa-bi-mat");
  });

  it("chưa cấu hình ECOSYSTEM_URL hoặc khóa thì disabled, không gọi mạng", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await fetchEcosystemStaff({} as NodeJS.ProcessEnv)).toEqual({ source: "disabled" });
    expect(await fetchEcosystemBranches({ ECOSYSTEM_URL: "http://eco.local" } as unknown as NodeJS.ProcessEnv)).toEqual({ source: "disabled" });
    expect(await fetchEcosystemRoles({ ECOSYSTEM_SERVICE_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toEqual({ source: "disabled" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
