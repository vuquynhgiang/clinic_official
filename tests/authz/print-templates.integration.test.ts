import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as deleteTemplate, GET as listTemplates, PUT as putTemplate } from "@/app/api/settings/print/templates/route";
import { DELETE as deleteLogo, GET as getLogo, POST as postLogo } from "@/app/api/settings/print/logo/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { getPrintIdentity } from "@/server/settings/application/print-identity";
import { getPrintTemplate } from "@/server/settings/application/print-templates";
import { defaultPrintTemplate, PRINT_DOC_TYPES } from "@/shared/print-templates";
import { resetTestDatabase } from "../inventory/test-database";

const files = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));
vi.mock("@/server/storage", () => ({
  getFileStorage: () => ({
    put: async (input: { key: string; body: Buffer }) => { files.set(input.key, input.body); return { key: input.key, size: input.body.length, contentType: "" }; },
    get: async (key: string) => files.get(key) ?? null,
    delete: async (key: string) => { files.delete(key); },
  }),
}));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const put = (docType: string, config: unknown) => putTemplate(new Request("http://localhost/api/settings/print/templates", { method: "PUT", body: JSON.stringify({ docType, config }) }));
const del = (docType: string) => deleteTemplate(new Request(`http://localhost/api/settings/print/templates?docType=${docType}`, { method: "DELETE" }));
const logoRequest = (type: string, size = 100) => {
  const form = new FormData();
  form.append("logo", new File([new Uint8Array(size)], "logo", { type }));
  return new Request("http://localhost/api/settings/print/logo", { method: "POST", body: form });
};

beforeEach(async () => {
  await resetTestDatabase(prisma);
  files.clear();
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h", isOwner: true } })).id;
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("mẫu in theo loại phiếu", () => {
  it("chưa cấu hình thì mọi loại phiếu dùng mặc định và không đánh dấu custom", async () => {
    as(["MANAGER"]);
    const items = (await (await listTemplates()).json()).items as Array<{ docType: string; custom: boolean; template: unknown }>;
    expect(items.map((item) => item.docType)).toEqual([...PRINT_DOC_TYPES]);
    expect(items.every((item) => !item.custom)).toBe(true);
    expect(items[0].template).toEqual(defaultPrintTemplate("VISIT"));
  });

  it("lưu mẫu một loại phiếu, các loại khác giữ mặc định; khôi phục thì xóa mẫu riêng; có ghi nhật ký", async () => {
    as(["MANAGER"]);
    const config = { paper: "A5", fontSize: "LARGE", patientFields: ["fullName", "patientCode"], signers: [{ key: "SPECIALIST", label: "BS chuyên khoa" }, { key: "PATIENT", label: "Người bệnh" }] };
    expect((await put("CLS_RESULT", config)).status).toBe(200);
    expect(await getPrintTemplate(prisma, "CLS_RESULT")).toEqual(config);
    expect(await getPrintTemplate(prisma, "VISIT")).toEqual(defaultPrintTemplate("VISIT"));
    expect((await del("CLS_RESULT")).status).toBe(200);
    expect(await getPrintTemplate(prisma, "CLS_RESULT")).toEqual(defaultPrintTemplate("CLS_RESULT"));
    expect(await prisma.auditEvent.count({ where: { action: { in: ["PRINT_TEMPLATE_UPDATED", "PRINT_TEMPLATE_RESET"] } } })).toBe(2);
  });

  it("từ chối cấu hình sai: trường hoặc người ký loại phiếu không hỗ trợ, trùng lặp, chức danh trống, quá 4 người ký, loại phiếu lạ", async () => {
    as(["MANAGER"]);
    const base = defaultPrintTemplate("CLS_RESULT");
    expect((await put("CLS_RESULT", { ...base, patientFields: ["fullName", "diagnosis"] })).status).toBe(400); // phiếu kết quả không in chẩn đoán
    expect((await put("CLS_RESULT", { ...base, signers: [{ key: "CASHIER", label: "Thu ngân" }] })).status).toBe(400);
    expect((await put("VISIT", { ...defaultPrintTemplate("VISIT"), patientFields: ["fullName", "fullName"] })).status).toBe(400);
    expect((await put("VISIT", { ...defaultPrintTemplate("VISIT"), signers: [{ key: "PRINTER", label: "  " }] })).status).toBe(400);
    expect((await put("VISIT", { ...defaultPrintTemplate("VISIT"), paper: "A3" })).status).toBe(400);
    expect((await put("KHONG_CO", base)).status).toBe(400);
    expect(await prisma.printTemplate.count()).toBe(0);
  });

  it("cho phép không in khối thông tin hoặc chữ ký; cấu hình hỏng trong DB thì trang in rơi về mặc định", async () => {
    as(["MANAGER"]);
    expect((await put("RECEIPT", { ...defaultPrintTemplate("RECEIPT"), patientFields: [], signers: [] })).status).toBe(200);
    expect(await getPrintTemplate(prisma, "RECEIPT")).toMatchObject({ patientFields: [], signers: [] });
    await prisma.printTemplate.update({ where: { docType: "RECEIPT" }, data: { config: { rác: true } } });
    expect(await getPrintTemplate(prisma, "RECEIPT")).toEqual(defaultPrintTemplate("RECEIPT"));
  });

  it("chỉ người có print.manage mới xem và sửa mẫu", async () => {
    as(["TECHNICIAN"]);
    expect((await listTemplates()).status).toBe(403);
    expect((await put("VISIT", defaultPrintTemplate("VISIT"))).status).toBe(403);
    expect((await del("VISIT")).status).toBe(403);
    as(["DOCTOR"]);
    expect((await put("VISIT", defaultPrintTemplate("VISIT"))).status).toBe(403);
    as(["MANAGER"]);
    expect((await put("VISIT", defaultPrintTemplate("VISIT"))).status).toBe(200);
  });
});

describe("logo phòng khám", () => {
  it("tải lên, mọi nhân viên đăng nhập xem được, thay logo xóa tệp cũ, xóa logo; kiểm tra loại và dung lượng", async () => {
    as(["MANAGER"]);
    expect((await postLogo(logoRequest("image/gif"))).status).toBe(400);
    expect((await postLogo(logoRequest("image/png", 3 * 1024 * 1024))).status).toBe(400);
    expect((await postLogo(logoRequest("image/png"))).status).toBe(200);
    expect(files.size).toBe(1);
    expect((await getPrintIdentity(prisma)).logoUrl).toMatch(/^\/api\/settings\/print\/logo\?v=\d+$/);
    as(["TECHNICIAN"]);
    const viewed = await getLogo();
    expect(viewed.status).toBe(200);
    expect(viewed.headers.get("content-type")).toBe("image/png");
    as(["MANAGER"]);
    expect((await postLogo(logoRequest("image/jpeg"))).status).toBe(200);
    expect(files.size).toBe(1); // tệp cũ đã xóa
    expect((await deleteLogo()).status).toBe(200);
    expect(files.size).toBe(0);
    expect((await getPrintIdentity(prisma)).logoUrl).toBeNull();
    expect((await getLogo()).status).toBe(404);
  });

  it("chỉ người có print.manage mới đổi hoặc xóa logo", async () => {
    as(["DOCTOR"]);
    expect((await postLogo(logoRequest("image/png"))).status).toBe(403);
    expect((await deleteLogo()).status).toBe(403);
  });
});
