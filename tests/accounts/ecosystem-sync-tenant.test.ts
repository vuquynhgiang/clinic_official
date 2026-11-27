import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { syncAccountWithEcosystem } from "@/server/accounts/application/ecosystem-sync";
import { runWithTenant } from "@/server/tenancy/tenant-context";

/**
 * Hồi quy (phát hiện bởi kiểm thử SSO đầu-cuối): đồng bộ lúc đăng nhập/làm mới phiên phải dùng cấu hình của PHÒNG KHÁM đang
 * truy cập (khóa dịch vụ riêng ở database dùng chung), không phải biến môi trường chung. Dùng nhầm thì nhân viên đã bị khóa
 * bên Ecosystem vẫn làm mới được phiên.
 */
describe("đồng bộ nhân sự theo cấu hình của phòng khám", () => {
  const saved = { url: process.env.ECOSYSTEM_URL, key: process.env.ECOSYSTEM_SERVICE_KEY, mode: process.env.TENANCY_MODE };
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.ECOSYSTEM_URL = saved.url;
    process.env.ECOSYSTEM_SERVICE_KEY = saved.key;
    process.env.TENANCY_MODE = saved.mode;
  });

  it("dùng khóa dịch vụ của phòng khám và khóa tài khoản của nhân sự đã bị khóa bên Ecosystem", async () => {
    process.env.ECOSYSTEM_URL = "http://eco-api.test";
    process.env.ECOSYSTEM_SERVICE_KEY = ""; // database dùng chung: không có khóa chung
    const member = randomUUID();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [{ id: member, email: "nv@x.vn", status: "DISABLED", isOwner: false, roles: ["DOCTOR"], branchIds: [] }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const account = { id: randomUUID(), externalSubject: member, rolesSyncedAt: null, isOwner: false, active: true, roles: ["DOCTOR"] };
    const prisma = {
      doctorAccount: { findMany: vi.fn(async () => [account]), update: vi.fn(async () => account), count: vi.fn(async () => 1) },
      authSession: { updateMany: vi.fn(async () => ({ count: 1 })) },
      auditEvent: { create: vi.fn(async () => ({})) },
    } as unknown as PrismaClient;

    const outcome = await runWithTenant(randomUUID(), () => syncAccountWithEcosystem(prisma, account), { ecosystemServiceKey: "khoa-cua-phong-kham", storagePrefix: "t" });

    expect(outcome).toBe("locked");
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect((init.headers as Record<string, string>)["x-service-key"]).toBe("khoa-cua-phong-kham");
  });
});
