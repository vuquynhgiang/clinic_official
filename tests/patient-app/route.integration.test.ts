import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { GET, POST } from "@/app/api/patient-app/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
const post = (body: unknown) => POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: randomUUID(), username: "d", displayName: "TK", sessionId: "s", roles, isOwner });

beforeEach(async () => {
  process.env.RBAC_MODE = "off";
  delete process.env.PATIENT_API_URL; delete process.env.ECOSYSTEM_SERVICE_KEY;
  vi.restoreAllMocks();
  await resetTestDatabase(prisma);
  as([], true);
});
afterAll(async () => { process.env.RBAC_MODE = "off"; await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("API kết nối app bệnh nhân", () => {
  it("chưa cấu hình dịch vụ thì báo configured=false và không bật được (409); tắt vẫn được", async () => {
    expect(await (await GET(new Request("http://localhost/x"))).json()).toMatchObject({ configured: false, enabled: false, linkedPatients: 0, lastRunAt: null });
    const res = await post({ action: "enable" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NOT_CONFIGURED");
    expect((await post({ action: "disable" })).status).toBe(200);
  });

  it("bật khi đã cấu hình thì chạy đồng bộ ngay và trả kết quả; tắt thì ngừng", async () => {
    process.env.PATIENT_API_URL = "http://patient.test"; process.env.ECOSYSTEM_SERVICE_KEY = "thc_key_0123456789abcdef";
    await prisma.patient.create({ data: { patientCode: "BN1", fullName: "An", phoneNormalized: "0901234567" } });
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      calls.push(String(url));
      return new Response(JSON.stringify(String(url).includes("patient-index") ? { upserted: 1, removed: 0 } : { items: [], nextCursor: 0 }), { status: 200 });
    });
    const res = await post({ action: "enable" });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ configured: true, enabled: true, outcome: { status: "OK", pushed: 1 } });
    expect(calls).toEqual(["http://patient.test/service/patient-index", "http://patient.test/service/patient-links?cursor=0&limit=200"]);
    const off = await (await post({ action: "disable" })).json();
    expect(off.enabled).toBe(false);
    expect((await post({ action: "sync" })).status).toBe(200);
    expect(calls).toHaveLength(2); // đã tắt nên không gọi thêm
    vi.unstubAllGlobals();
  });

  it("thao tác lạ bị 400; chưa đăng nhập bị 401; chỉ chủ phòng khám đổi được, người chỉ xem thì xem được trạng thái", async () => {
    expect((await post({ action: "xoa" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    process.env.RBAC_MODE = "enforce";
    as(["DOCTOR"]);
    expect((await post({ action: "disable" })).status).toBe(403);
    expect((await GET(new Request("http://localhost/x"))).status).toBe(200);
    mockedDoctor.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/x"))).status).toBe(401);
  });
});
