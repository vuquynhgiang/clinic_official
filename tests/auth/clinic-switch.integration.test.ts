import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listSwitchableClinics } from "@/server/auth/application/clinic-switch";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const ENV = { ECOSYSTEM_URL: "http://eco-api.test", ECOSYSTEM_PORTAL_URL: "http://eco-web.test", ECOSYSTEM_SERVICE_KEY: "service-key-of-pk-a-000000" };

beforeEach(async () => { await resetTestDatabase(prisma); for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value); });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const account = (externalSubject: string | null) => prisma.doctorAccount.create({ data: { username: `bs-${randomUUID().slice(0, 8)}`, displayName: "Bác sĩ", passwordHash: "x", externalSubject } });

describe("popup Đổi phòng khám", () => {
  it("hỏi Ecosystem bằng khóa dịch vụ của phòng khám này, cho đúng thành viên của phiên; trả link đăng nhập một lần của từng phòng khám", async () => {
    const member = randomUUID();
    const doctor = await account(member);
    const calls: Array<{ url: string; key: string | null; body: unknown }> = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, key: new Headers(init.headers).get("x-service-key"), body: JSON.parse(String(init.body)) });
      return Response.json({ items: [
        { tenant_id: "t-a", tenant_name: "Phòng khám A", status: "ACTIVE", is_owner: true, roles: [], current: true, thclinic_url: "http://pk-a.thclinic.test:3020" },
        { tenant_id: "t-b", tenant_name: "Phòng khám B", status: "TRIAL", is_owner: false, roles: ["DOCTOR"], current: false, thclinic_url: "http://pk-b.thclinic.test:3020/" },
        { tenant_id: "t-c", tenant_name: "Chưa lên TH Clinic", status: "ACTIVE", is_owner: false, roles: [], current: false, thclinic_url: null },
      ] });
    }) as unknown as typeof fetch;

    const result = await listSwitchableClinics(prisma, doctor.id, fetchFn);
    expect(calls).toEqual([{ url: "http://eco-api.test/sso/clinics", key: ENV.ECOSYSTEM_SERVICE_KEY, body: { tenant_user_id: member } }]);
    expect(result).toEqual({ kind: "ok", items: [
      { tenantId: "t-a", name: "Phòng khám A", status: "ACTIVE", isOwner: true, roles: [], current: true, switchUrl: "http://pk-a.thclinic.test:3020/api/auth/sso/start" },
      { tenantId: "t-b", name: "Phòng khám B", status: "TRIAL", isOwner: false, roles: ["DOCTOR"], current: false, switchUrl: "http://pk-b.thclinic.test:3020/api/auth/sso/start" },
    ] });
  });

  it("tài khoản cục bộ, chưa nối đăng nhập một lần hoặc Ecosystem lỗi thì không gọi/không đoán danh sách", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await listSwitchableClinics(prisma, (await account(null)).id, fetchFn)).toEqual({ kind: "local_account" });
    expect(fetchFn).not.toHaveBeenCalled();
    const linked = await account(randomUUID());
    expect(await listSwitchableClinics(prisma, linked.id, fetchFn)).toEqual({ kind: "unavailable" });
    expect(await listSwitchableClinics(prisma, linked.id, (async () => { throw new Error("mất mạng"); }) as unknown as typeof fetch)).toEqual({ kind: "unavailable" });
    vi.stubEnv("ECOSYSTEM_SERVICE_KEY", "");
    expect(await listSwitchableClinics(prisma, linked.id, fetchFn)).toEqual({ kind: "not_configured" });
  });
});
