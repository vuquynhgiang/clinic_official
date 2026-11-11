import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getRoute, PUT as putRoute } from "@/app/api/settings/print/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { getPrintIdentity } from "@/server/settings/application/print-identity";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const put = (body: unknown) => putRoute(new Request("http://localhost/api/settings/print", { method: "PUT", body: JSON.stringify(body) }));

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h", isOwner: true } })).id;
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("nhận diện phòng khám trên phiếu in", () => {
  it("chưa cấu hình thì tên in rơi về tên doanh nghiệp rồi TH CLINIC, các dòng còn lại trống", async () => {
    expect(await getPrintIdentity(prisma)).toMatchObject({ name: "TH CLINIC", tagline: "", address: "", signPlace: "" });
    await prisma.tenantSettings.create({ data: { id: 1, businessName: "Phòng khám An Phúc", stages: {} } });
    expect((await getPrintIdentity(prisma)).name).toBe("Phòng khám An Phúc");
  });

  it("lưu cắt khoảng trắng, trả về đúng, tên in đè tên doanh nghiệp; trường thiếu thì giữ, chuỗi trống thì xóa; có ghi nhật ký", async () => {
    as(["MANAGER"]);
    const saved = await put({ displayName: "  PK An Phúc  ", address: "1 Lê Lợi", contact: "0900000000", signPlace: "Huế", tagline: "Siêu âm" });
    expect(saved.status).toBe(200);
    expect((await saved.json()).item).toMatchObject({ displayName: "PK An Phúc", address: "1 Lê Lợi", signPlace: "Huế" });
    expect(await getPrintIdentity(prisma)).toMatchObject({ name: "PK An Phúc", address: "1 Lê Lợi", contact: "0900000000", signPlace: "Huế" });
    await put({ address: "" });
    expect(await getPrintIdentity(prisma)).toMatchObject({ address: "", contact: "0900000000" });
    expect(await prisma.auditEvent.count({ where: { action: "PRINT_IDENTITY_UPDATED" } })).toBe(2);
  });

  it("giới hạn độ dài và từ chối trường lạ", async () => {
    as(["MANAGER"]);
    expect((await put({ displayName: "x".repeat(201) })).status).toBe(400);
    expect((await put({ unknown: "x" })).status).toBe(400);
  });

  it("chỉ người có print.manage mới xem và lưu được cấu hình", async () => {
    as(["TECHNICIAN"]);
    expect((await getRoute()).status).toBe(403);
    expect((await put({ displayName: "X" })).status).toBe(403);
    as(["DOCTOR"]);
    expect((await put({ displayName: "X" })).status).toBe(403);
    as(["MANAGER"]);
    expect((await getRoute()).status).toBe(200);
    as([], true);
    expect((await put({ displayName: "X" })).status).toBe(200);
  });
});
