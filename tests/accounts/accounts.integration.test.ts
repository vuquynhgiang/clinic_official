import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/accounts/route";
import { PATCH as patchRoute } from "@/app/api/accounts/[id]/route";
import { POST as resetRoute } from "@/app/api/accounts/[id]/reset-password/route";
import { authenticate, refreshSession } from "@/server/auth/application/auth-service";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import type { EcosystemStaff, StaffResult } from "@/server/entitlement/staff-client";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const mocks = vi.hoisted(() => ({ entitlement: { source: "disabled", entitlement: null } as unknown, staff: { source: "disabled" } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => mocks.entitlement }));
vi.mock("@/server/entitlement/staff-client", () => ({ fetchEcosystemStaff: async () => mocks.staff }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let owner = "";

const PASSWORD = "mat-khau-dai-12345";
type Body = { accounts?: Array<{ id: string; username: string; active: boolean; isSelf: boolean; link: { email: string | null; status: string | null } | null }>; unlinkedStaff?: EcosystemStaff[]; ecosystem?: string; quota?: { maxUsers: number | null; activeUsers: number }; error?: { code: string; message: string }; id?: string };
const json = (method: string, body?: unknown) => new Request("http://localhost/api/accounts", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const list = async () => (await listRoute()).json() as Promise<Body>;
const create = async (body: unknown) => { const response = await createRoute(json("POST", body)); return { status: response.status, body: await response.json() as Body }; };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const setActive = (id: string, active: unknown) => patchRoute(json("PATCH", { active }), ctx(id));
const staffMember = (status: EcosystemStaff["status"] = "ACTIVE"): EcosystemStaff => ({ id: randomUUID(), email: `nv-${randomUUID().slice(0, 6)}@x.vn`, status, isOwner: false, roles: ["DOCTOR"], branchIds: [] });
const withStaff = (...items: EcosystemStaff[]) => { mocks.staff = { source: "ok", items } satisfies StaffResult; };
const withQuota = (max: number) => { mocks.entitlement = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType: "CLINIC", status: "ACTIVE", validUntil: null, flags: {}, quotas: { max_users: max }, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState; };

beforeEach(async () => {
  await resetTestDatabase(prisma);
  await prisma.doctorAccount.deleteMany();
  owner = (await prisma.doctorAccount.create({ data: { username: "chu", displayName: "Chủ phòng khám", passwordHash: "x" } })).id;
  mockedDoctor.mockResolvedValue({ id: owner, username: "chu", displayName: "Chủ", sessionId: "s" });
  mocks.entitlement = { source: "disabled", entitlement: null };
  mocks.staff = { source: "disabled" };
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("tài khoản TH Clinic", () => {
  it("liệt kê tài khoản cục bộ khi chưa kết nối Ecosystem", async () => {
    const view = await list();
    expect(view.ecosystem).toBe("disabled");
    expect(view.accounts).toEqual([expect.objectContaining({ username: "chu", active: true, isSelf: true, link: null })]);
    expect(view.quota).toEqual({ maxUsers: null, activeUsers: 1 });
  });

  it("tạo tài khoản: đăng nhập được bằng mật khẩu đã đặt, ghi audit, kiểm tra đầu vào và trùng tên", async () => {
    const created = await create({ username: " BS.An ", displayName: "  Bác sĩ An ", password: PASSWORD });
    expect(created.status).toBe(201);
    expect((await authenticate(prisma, { username: "bs.an", password: PASSWORD })).token).toBeTruthy();
    expect(await prisma.auditEvent.count({ where: { action: "account.create", objectId: created.body.id } })).toBe(1);
    expect((await create({ username: "bs.an", displayName: "Khác", password: PASSWORD })).status).toBe(409);
    for (const bad of [{ username: "a", displayName: "x", password: PASSWORD }, { username: "Hợp lệ?", displayName: "x", password: PASSWORD }, { username: "bs.binh", displayName: "", password: PASSWORD }, { username: "bs.binh", displayName: "x", password: "ngan" }, { username: "bs.binh", displayName: "x", password: PASSWORD, externalSubject: 5 }]) {
      expect((await create(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await prisma.doctorAccount.count()).toBe(2);
  });

  it("hạn ngạch max_users chỉ đếm tài khoản đang hoạt động: vượt thì 403, khóa bớt thì tạo được", async () => {
    withQuota(2);
    expect((await create({ username: "nv1", displayName: "NV 1", password: PASSWORD })).status).toBe(201);
    const over = await create({ username: "nv2", displayName: "NV 2", password: PASSWORD });
    expect(over.status).toBe(403);
    expect(over.body.error?.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    const nv1 = (await list()).accounts!.find((account) => account.username === "nv1")!;
    expect((await setActive(nv1.id, false)).status).toBe(204);
    expect((await create({ username: "nv2", displayName: "NV 2", password: PASSWORD })).status).toBe(201);
    expect((await list()).quota).toEqual({ maxUsers: 2, activeUsers: 2 });
    expect((await setActive(nv1.id, true)).status).toBe(403); // mở khóa cũng phải nằm trong hạn ngạch
  });

  it("liên kết với nhân sự Ecosystem: hiện nhân sự chưa có tài khoản, mỗi nhân sự một tài khoản, không liên kết người bị khóa hoặc khi không kéo được danh sách", async () => {
    const member = staffMember(); const disabled = staffMember("DISABLED");
    withStaff(member, disabled);
    const before = await list();
    expect(before.ecosystem).toBe("ok");
    expect(before.unlinkedStaff!.map((item) => item.id)).toEqual([member.id]);
    expect((await create({ username: "nv.lien.ket", displayName: "NV", password: PASSWORD, externalSubject: member.id })).status).toBe(201);
    expect((await create({ username: "nv.khac", displayName: "NV", password: PASSWORD, externalSubject: member.id })).status).toBe(409);
    expect((await create({ username: "nv.khoa", displayName: "NV", password: PASSWORD, externalSubject: disabled.id })).status).toBe(400);
    expect((await create({ username: "nv.la", displayName: "NV", password: PASSWORD, externalSubject: randomUUID() })).status).toBe(400);
    const after = await list();
    expect(after.unlinkedStaff).toEqual([]);
    expect(after.accounts!.find((account) => account.username === "nv.lien.ket")?.link).toEqual({ email: member.email, status: "ACTIVE", roles: ["DOCTOR"], branchIds: [] });
    mocks.staff = { source: "unavailable" };
    expect((await create({ username: "nv.loi", displayName: "NV", password: PASSWORD, externalSubject: member.id })).status).toBe(400);
    const degraded = await list();
    expect(degraded.ecosystem).toBe("unavailable");
    expect(degraded.accounts).toHaveLength(2); // màn vẫn dùng được khi Ecosystem không với tới
  });

  it("nhân sự bị khóa bên Ecosystem thì tài khoản gắn với họ bị khóa khi kéo danh sách: thu hồi phiên, không mở khóa tay được", async () => {
    const member = staffMember();
    withStaff(member);
    const { body } = await create({ username: "nv.nghi", displayName: "NV nghỉ", password: PASSWORD, externalSubject: member.id });
    const session = await authenticate(prisma, { username: "nv.nghi", password: PASSWORD });
    withStaff({ ...member, status: "DISABLED" });
    const view = await list();
    expect(view.accounts!.find((account) => account.id === body.id)).toMatchObject({ active: false, link: { status: "DISABLED" } });
    expect((await prisma.authSession.findFirst({ where: { tokenHash: { not: "" }, doctorId: body.id } }))?.revokedAt).not.toBeNull();
    expect(session.token).toBeTruthy();
    expect(await prisma.auditEvent.count({ where: { action: "account.lock_by_ecosystem", objectId: body.id } })).toBe(1);
    expect((await setActive(body.id!, true)).status).toBe(400);
    await expect(authenticate(prisma, { username: "nv.nghi", password: PASSWORD })).rejects.toThrow();
  });

  it("khóa và mở khóa: không tự khóa mình, luôn còn một tài khoản hoạt động, khóa thì thu hồi phiên", async () => {
    const { body } = await create({ username: "nv.a", displayName: "NV A", password: PASSWORD });
    await authenticate(prisma, { username: "nv.a", password: PASSWORD });
    expect((await setActive(owner, false)).status).toBe(400);
    expect((await setActive(body.id!, false)).status).toBe(204);
    expect(await prisma.authSession.count({ where: { doctorId: body.id, revokedAt: null } })).toBe(0);
    expect((await setActive(body.id!, false)).status).toBe(204); // lặp lại không đổi gì
    expect(await prisma.auditEvent.count({ where: { action: "account.lock" } })).toBe(1);
    await expect(authenticate(prisma, { username: "nv.a", password: PASSWORD })).rejects.toThrow();
    expect((await setActive(body.id!, true)).status).toBe(204);
    expect((await authenticate(prisma, { username: "nv.a", password: PASSWORD })).token).toBeTruthy();
    expect((await setActive(randomUUID(), false)).status).toBe(404);
    expect((await setActive(body.id!, "x")).status).toBe(400);
    // Tài khoản khác khóa chủ: được, nhưng không được khóa người cuối cùng.
    mockedDoctor.mockResolvedValue({ id: body.id!, username: "nv.a", displayName: "NV A", sessionId: "s" });
    expect((await setActive(owner, false)).status).toBe(204);
    expect((await setActive(body.id!, false)).status).toBe(400);
  });

  it("đặt lại mật khẩu: mật khẩu mới dùng được, người bị đặt lại phải đăng nhập lại, kiểm tra độ dài", async () => {
    const { body } = await create({ username: "nv.b", displayName: "NV B", password: PASSWORD });
    await authenticate(prisma, { username: "nv.b", password: PASSWORD });
    const reset = (id: string, password: unknown) => resetRoute(json("POST", { password }), ctx(id));
    expect((await reset(body.id!, "ngan")).status).toBe(400);
    expect((await reset(randomUUID(), PASSWORD)).status).toBe(404);
    expect((await reset(body.id!, "mat-khau-moi-67890")).status).toBe(204);
    expect(await prisma.authSession.count({ where: { doctorId: body.id, revokedAt: null } })).toBe(0);
    await expect(authenticate(prisma, { username: "nv.b", password: PASSWORD })).rejects.toThrow();
    expect((await authenticate(prisma, { username: "nv.b", password: "mat-khau-moi-67890" })).token).toBeTruthy();
    expect(await prisma.auditEvent.count({ where: { action: "account.reset_password", objectId: body.id } })).toBe(1);
  });

  it("chưa đăng nhập thì 401", async () => {
    mockedDoctor.mockResolvedValue(null);
    expect((await listRoute()).status).toBe(401);
    expect((await createRoute(json("POST", {}))).status).toBe(401);
    expect((await setActive(owner, false)).status).toBe(401);
  });
});

describe("vai trò và đồng bộ với Ecosystem (RBAC R1)", () => {
  const roleOf = async (id: string) => prisma.doctorAccount.findUniqueOrThrow({ where: { id }, select: { roles: true, isOwner: true, rolesSyncedAt: true, active: true } });
  const ecoMember = (overrides: Partial<EcosystemStaff> = {}): EcosystemStaff => ({ ...staffMember(), roles: ["DOCTOR"], branchIds: [], ...overrides });

  it("tài khoản chỉ ở TH Clinic: chọn vai trò khi tạo, kiểm tra vai trò hợp lệ, sửa sau được và có audit", async () => {
    const created = await create({ username: "bs.minh", displayName: "BS Minh", password: PASSWORD, roles: ["DOCTOR", "DOCTOR", "CASHIER"] });
    expect(created.status).toBe(201);
    expect(await roleOf(created.body.id!)).toMatchObject({ roles: ["DOCTOR", "CASHIER"], isOwner: false, rolesSyncedAt: null });
    expect((await create({ username: "bs.sai", displayName: "x", password: PASSWORD, roles: ["OWNER"] })).status).toBe(400);
    expect((await create({ username: "bs.sai", displayName: "x", password: PASSWORD, roles: ["KHONG_CO"] })).status).toBe(400);
    expect((await create({ username: "bs.sai", displayName: "x", password: PASSWORD, roles: "DOCTOR" })).status).toBe(400);
    const patch = (id: string, body: unknown) => patchRoute(json("PATCH", body), ctx(id));
    expect((await patch(created.body.id!, { roles: ["STOREKEEPER"] })).status).toBe(204);
    expect(await roleOf(created.body.id!)).toMatchObject({ roles: ["STOREKEEPER"], isOwner: false });
    expect(await prisma.auditEvent.count({ where: { action: "account.set_roles", objectId: created.body.id } })).toBe(1);
    expect((await patch(created.body.id!, { roles: ["STOREKEEPER"] })).status).toBe(204); // không đổi: không thêm audit
    expect(await prisma.auditEvent.count({ where: { action: "account.set_roles", objectId: created.body.id } })).toBe(1);
  });

  it("luôn còn ít nhất một chủ đang hoạt động: không hạ quyền hoặc khóa chủ cuối cùng", async () => {
    await prisma.doctorAccount.update({ where: { id: owner }, data: { isOwner: true } });
    const other = (await create({ username: "nv.khac", displayName: "NV", password: PASSWORD, roles: ["DOCTOR"] })).body.id!;
    const patch = (id: string, body: unknown) => patchRoute(json("PATCH", body), ctx(id));
    expect((await patch(owner, { isOwner: false })).status).toBe(400);
    expect((await patch(other, { isOwner: true })).status).toBe(204);
    expect((await patch(owner, { isOwner: false })).status).toBe(204); // đã có chủ khác
    expect((await setActive(other, false)).status).toBe(400); // chủ cuối cùng
  });

  it("tài khoản đã liên kết lấy vai trò từ Ecosystem và không sửa tay được; mở màn Nhân viên thì đồng bộ lại", async () => {
    const member = ecoMember({ roles: ["DOCTOR", "CASHIER"] });
    withStaff(member);
    const created = await create({ username: "nv.lk", displayName: "NV", password: PASSWORD, externalSubject: member.id, roles: ["MANAGER"], isOwner: true });
    expect(await roleOf(created.body.id!)).toMatchObject({ roles: ["DOCTOR", "CASHIER"], isOwner: false }); // bỏ qua giá trị người dùng gửi
    expect((await patchRoute(json("PATCH", { roles: ["MANAGER"] }), ctx(created.body.id!))).status).toBe(400);
    withStaff({ ...member, roles: ["PHARMACIST"], isOwner: true });
    await list();
    expect(await roleOf(created.body.id!)).toMatchObject({ roles: ["PHARMACIST"], isOwner: true });
  });

  it("đăng nhập: cập nhật vai trò từ Ecosystem; nhân sự bị khóa thì không đăng nhập được; Ecosystem lỗi thì vẫn vào bằng bản chụp", async () => {
    const member = ecoMember({ roles: ["DOCTOR"] });
    withStaff(member);
    const { body } = await create({ username: "nv.dn", displayName: "NV", password: PASSWORD, externalSubject: member.id });
    withStaff({ ...member, roles: ["STOREKEEPER"] });
    expect((await authenticate(prisma, { username: "nv.dn", password: PASSWORD })).token).toBeTruthy();
    expect((await roleOf(body.id!)).roles).toEqual(["STOREKEEPER"]);
    mocks.staff = { source: "unavailable" };
    expect((await authenticate(prisma, { username: "nv.dn", password: PASSWORD })).token).toBeTruthy(); // lỗi mạng không chặn
    withStaff({ ...member, status: "DISABLED" });
    await expect(authenticate(prisma, { username: "nv.dn", password: PASSWORD })).rejects.toThrow();
    expect((await roleOf(body.id!)).active).toBe(false);
    expect(await prisma.auditEvent.count({ where: { action: "AUTH_LOGIN_FAILED", objectId: body.id } })).toBe(1);
  });

  it("tài khoản chỉ ở TH Clinic không bao giờ gọi Ecosystem lúc đăng nhập", async () => {
    await create({ username: "nv.cuc.bo", displayName: "NV", password: PASSWORD });
    mocks.staff = new Proxy({}, { get() { throw new Error("không được gọi Ecosystem"); } });
    expect((await authenticate(prisma, { username: "nv.cuc.bo", password: PASSWORD })).token).toBeTruthy();
  });

  it("làm mới phiên: đồng bộ khi bản chụp đã cũ hơn 10 phút (khóa thì không gia hạn), còn mới thì bỏ qua", async () => {
    const member = ecoMember();
    withStaff(member);
    const { body } = await create({ username: "nv.rf", displayName: "NV", password: PASSWORD, externalSubject: member.id });
    const first = await authenticate(prisma, { username: "nv.rf", password: PASSWORD });
    withStaff({ ...member, status: "DISABLED" });
    // bản chụp vừa được đồng bộ lúc đăng nhập: bỏ qua, vẫn làm mới được
    const refreshed = await refreshSession(prisma, first.refreshToken);
    expect(refreshed).not.toBeNull();
    await prisma.doctorAccount.update({ where: { id: body.id }, data: { rolesSyncedAt: new Date(Date.now() - 11 * 60 * 1000) } });
    expect(await refreshSession(prisma, refreshed!.refreshToken)).toBeNull();
    expect((await roleOf(body.id!)).active).toBe(false);
  });

  it("Ecosystem báo chủ duy nhất bị khóa: không khóa, chỉ ghi audit", async () => {
    const member = ecoMember({ isOwner: true });
    withStaff(member);
    await prisma.doctorAccount.update({ where: { id: owner }, data: { active: false } }); // bỏ chủ cũ: chủ liên kết là chủ hoạt động duy nhất
    const { body } = await create({ username: "chu.lk", displayName: "Chủ", password: PASSWORD, externalSubject: member.id });
    mockedDoctor.mockResolvedValue({ id: body.id!, username: "chu.lk", displayName: "Chủ", sessionId: "s" });
    withStaff({ ...member, status: "DISABLED" });
    await list();
    expect((await roleOf(body.id!)).active).toBe(true);
    expect(await prisma.auditEvent.count({ where: { action: "account.lock_by_ecosystem_skipped", objectId: body.id } })).toBe(1);
  });
});
