import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getSettingsRoute, PUT as putSettingsRoute } from "@/app/api/settings/route";
import { PATCH as patchAccount } from "@/app/api/accounts/[id]/route";
import { GET as listAccountsRoute } from "@/app/api/accounts/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { isNationalRxEnabled } from "@/server/integrations/national-rx/settings";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));
vi.mock("@/server/entitlement/staff-client", () => ({ fetchEcosystemStaff: async () => ({ source: "disabled" }) }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let ownerId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: ownerId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
// Cấu hình đơn thuốc quốc gia nằm trong Thông tin doanh nghiệp: cùng API /api/settings, phần `nationalRx`, cùng quyền sửa tên (org.manage).
const getSettings = () => getSettingsRoute();
const put = (body: unknown) => putSettingsRoute(new Request("http://localhost/api/settings", { method: "PUT", body: JSON.stringify({ nationalRx: body }) }));
const nationalRx = async () => (await (await getSettings()).json()).nationalRx;
const patch = (id: string, body: unknown) => patchAccount(new Request("http://localhost/api/accounts/x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const doctor = async (name: string) => (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: name, passwordHash: "h", roles: ["DOCTOR"] } })).id;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  ownerId = (await prisma.doctorAccount.create({ data: { username: `o-${randomUUID()}`, displayName: "Chủ", passwordHash: "h", isOwner: true } })).id;
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("cấu hình cơ sở cho đơn thuốc quốc gia", () => {
  it("mặc định tắt; chỉ bật được khi đủ mã bảo hiểm 5 ký tự và mã liên thông; xóa mã khi đang bật bị chặn; có ghi nhật ký", async () => {
    as([], true);
    const initial = await nationalRx();
    expect(initial).toMatchObject({ enabled: false, ready: false, facilityInsuranceCode: "", facilityLinkCode: "" });
    expect(await isNationalRxEnabled(prisma)).toBe(false);
    expect((await put({ enabled: true })).status).toBe(400); // chưa có mã
    expect((await put({ facilityInsuranceCode: "1234" })).status).toBe(400); // thiếu ký tự
    expect((await put({ facilityInsuranceCode: "123456" })).status).toBe(400);
    expect((await put({ facilityInsuranceCode: "12-45" })).status).toBe(400);
    expect((await put({ unknown: 1 })).status).toBe(400);
    const saved = await put({ facilityInsuranceCode: " 51001 ", facilityLinkCode: " CS12345 " });
    expect((await saved.json()).nationalRx).toMatchObject({ facilityInsuranceCode: "51001", facilityLinkCode: "CS12345", ready: true, enabled: false });
    expect(await isNationalRxEnabled(prisma)).toBe(false); // đủ mã nhưng chưa bật
    expect((await put({ enabled: true })).status).toBe(200);
    expect(await isNationalRxEnabled(prisma)).toBe(true);
    expect((await put({ facilityLinkCode: "" })).status).toBe(400); // đang bật mà xóa mã liên thông
    expect((await put({ enabled: false, facilityLinkCode: "" })).status).toBe(200);
    expect(await isNationalRxEnabled(prisma)).toBe(false);
    expect(await prisma.auditEvent.count({ where: { action: "NATIONAL_RX_SETTINGS_UPDATED" } })).toBe(3);
  });

  it("ràng buộc DB chặn bật khi thiếu mã dù đi đường khác", async () => {
    await expect(prisma.nationalRxSettings.create({ data: { id: 1, enabled: true } })).rejects.toThrow();
  });

  it("sửa cần org.manage như tên doanh nghiệp (mặc định chỉ chủ phòng khám); người có quyền xem Tổ chức vẫn xem được", async () => {
    as(["MANAGER"]);
    expect((await getSettings()).status).toBe(200);
    expect((await put({ facilityInsuranceCode: "51001" })).status).toBe(403);
    as(["DOCTOR"]);
    expect((await getSettings()).status).toBe(403); // không có quyền nhóm Quản trị
    as([], true);
    expect((await put({ facilityInsuranceCode: "51001" })).status).toBe(200);
  });

  it("lưu cùng lúc với tên doanh nghiệp; mã sai thì không lưu gì cả", async () => {
    as([], true);
    const both = await putSettingsRoute(new Request("http://localhost/api/settings", { method: "PUT", body: JSON.stringify({ businessName: "PK An Phúc", nationalRx: { facilityInsuranceCode: "51001", facilityLinkCode: "CS1" } }) }));
    expect(both.status).toBe(200);
    expect(await both.json()).toMatchObject({ businessName: "PK An Phúc", nationalRx: { facilityInsuranceCode: "51001" } });
    const bad = await putSettingsRoute(new Request("http://localhost/api/settings", { method: "PUT", body: JSON.stringify({ businessName: "Tên khác", nationalRx: { facilityInsuranceCode: "xx" } }) }));
    expect(bad.status).toBe(400);
    expect((await (await getSettings()).json()).businessName).toBe("PK An Phúc"); // phần tên không bị lưu khi mã sai
  });

  it("danh sách bác sĩ chỉ gồm tài khoản có vai trò Bác sĩ, cho biết ai đã đủ số chứng chỉ hành nghề và mã liên thông", async () => {
    const full = await doctor("BS Đủ");
    await doctor("BS Thiếu");
    as(["MANAGER"]);
    expect((await patch(full, { profile: { practiceLicenseNo: "001234/QNG-CCHN", nationalRxCode: "BS001234" } })).status).toBe(204);
    as([], true);
    const doctors = (await nationalRx()).doctors as Array<{ displayName: string; ready: boolean }>;
    expect(doctors.find((item) => item.displayName === "BS Đủ")?.ready).toBe(true);
    expect(doctors.find((item) => item.displayName === "BS Thiếu")?.ready).toBe(false);
    expect(doctors.some((item) => item.displayName === "Chủ")).toBe(false); // chủ phòng khám không có vai trò Bác sĩ thì không nằm trong danh sách
  });
});

describe("hồ sơ hành nghề của bác sĩ", () => {
  it("lưu cắt khoảng trắng, hiện trong danh sách tài khoản, trường thiếu thì giữ, chuỗi trống thì xóa, có ghi nhật ký", async () => {
    const id = await doctor("BS A");
    as(["MANAGER"]);
    expect((await patch(id, { profile: { practiceLicenseNo: "  CCHN-1  ", nationalRxCode: " BS1 ", specialty: "Cơ xương khớp" } })).status).toBe(204);
    const listed = (await (await listAccountsRoute()).json()).accounts as Array<{ id: string; profile: unknown }>;
    expect(listed.find((item) => item.id === id)?.profile).toEqual({ practiceLicenseNo: "CCHN-1", nationalRxCode: "BS1", specialty: "Cơ xương khớp" });
    expect((await patch(id, { profile: { specialty: "" } })).status).toBe(204);
    expect(await prisma.doctorAccount.findUniqueOrThrow({ where: { id } })).toMatchObject({ practiceLicenseNo: "CCHN-1", nationalRxCode: "BS1", specialty: null });
    expect((await patch(id, { profile: { specialty: "" } })).status).toBe(204); // không đổi thì không ghi thêm
    expect(await prisma.auditEvent.count({ where: { action: "account.update_profile" } })).toBe(2);
  });

  it("chỉ tài khoản có vai trò Bác sĩ mới có hồ sơ hành nghề", async () => {
    const staff = (await prisma.doctorAccount.create({ data: { username: `n-${randomUUID()}`, displayName: "Thu ngân", passwordHash: "h", roles: ["CASHIER"] } })).id;
    as(["MANAGER"]);
    expect((await patch(staff, { profile: { specialty: "x" } })).status).toBe(400);
  });

  it("mã liên thông là duy nhất, quá dài hoặc trường lạ bị từ chối; cần staff.manage", async () => {
    const a = await doctor("BS A");
    const b = await doctor("BS B");
    as(["MANAGER"]);
    expect((await patch(a, { profile: { nationalRxCode: "BS777" } })).status).toBe(204);
    expect((await patch(b, { profile: { nationalRxCode: "BS777" } })).status).toBe(400);
    expect((await patch(a, { profile: { practiceLicenseNo: "x".repeat(51) } })).status).toBe(400);
    expect((await patch(a, { profile: { matKhau: "x" } })).status).toBe(400);
    expect((await patch(a, { profile: "x" })).status).toBe(400);
    expect((await patch(randomUUID(), { profile: { specialty: "x" } })).status).toBe(404);
    as(["DOCTOR"]);
    expect((await patch(a, { profile: { specialty: "x" } })).status).toBe(403);
  });
});
