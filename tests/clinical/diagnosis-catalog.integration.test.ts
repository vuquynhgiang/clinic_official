import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listFormsRoute } from "@/app/api/catalogs/treatment-forms/route";
import { PATCH as toggleFormRoute } from "@/app/api/catalogs/treatment-forms/[code]/route";
import { GET as searchIcdRoute } from "@/app/api/catalogs/icd10/route";
import { POST as importIcdRoute } from "@/app/api/catalogs/icd10/import/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createVisit, updateVisit } from "@/server/clinical/application/visit-service";
import { chapterOf, getIcd10Summary } from "@/server/clinical/application/diagnosis-catalog";
import { redactVisit } from "@/server/authz/visit-access";
import { clinicToday } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
const patients = new PrismaPatientRepository(prisma);
const visits = new PrismaVisitRepository(prisma);
let doctorId = "";
let patientId = "";
const as = (roles: string[], isOwner = false) => vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });
const csvRequest = (text: string, name = "icd.csv") => { const form = new FormData(); form.append("file", new File([text], name, { type: "text/csv" })); return new Request("http://localhost/api/catalogs/icd10/import", { method: "POST", body: form }); };
const search = async (term: string) => (await (await searchIcdRoute(new Request(`http://localhost/api/catalogs/icd10?search=${encodeURIComponent(term)}`))).json()).items as Array<{ code: string; name: string }>;
const full = (extra: Record<string, unknown> = {}) => ({ patientId, visitDate: clinicToday(), ...extra });
const newVisit = (extra: Record<string, unknown> = {}) => createVisit({ patientId, visitDate: clinicToday(), ...extra }, doctorId, visits, { idempotencyKey: randomUUID(), today: clinicToday() });

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "BS", passwordHash: "h", isOwner: true } })).id;
  patientId = (await createPatient({ fullName: "BN", gender: "Nam", birthDate: "1990-01-01", birthYear: null, phoneRaw: "0900000001", address: null, notes: null }, doctorId, patients, { idempotencyKey: randomUUID() })).id;
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("danh mục nạp sẵn", () => {
  it("có 13 hình thức điều trị (mã ngoại trú bật sẵn) và 22 chương ICD-10", async () => {
    const forms = await prisma.treatmentForm.findMany({ orderBy: { sortOrder: "asc" } });
    expect(forms.map((form) => form.code)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13"]);
    expect(forms.filter((form) => form.active).map((form) => form.code)).toEqual(["01", "02", "05", "07", "08"]);
    expect(await prisma.icd10Chapter.count()).toBe(22);
    expect((await prisma.icd10Chapter.findUniqueOrThrow({ where: { chapter: "X" } })).rangeCode).toBe("J00–J99");
  });

  it("chapterOf xếp mã vào đúng chương theo dải mã", async () => {
    const chapters = await prisma.icd10Chapter.findMany();
    expect(chapterOf("A09", chapters)).toBe("I");
    expect(chapterOf("B99", chapters)).toBe("I");
    expect(chapterOf("J00", chapters)).toBe("X");
    expect(chapterOf("H25.1", chapters)).toBe("VII");
    expect(chapterOf("H66", chapters)).toBe("VIII");
    expect(chapterOf("M54.5", chapters)).toBe("XIII");
    expect(chapterOf("S72.00", chapters)).toBe("XIX");
    expect(chapterOf("U07.1", chapters)).toBe("XXII");
  });
});

describe("hình thức điều trị theo quyền và theo phiếu khám", () => {
  it("danh sách chỉ gồm mã đang bật; bật tắt cần catalog.manage; mã tắt không chọn được nhưng phiếu cũ giữ mã", async () => {
    as(["DOCTOR"]);
    expect(((await (await listFormsRoute(new Request("http://localhost/x?all=1"))).json()).items as unknown[]).length).toBe(5); // bác sĩ không xin được ?all
    expect((await toggleFormRoute(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), { params: Promise.resolve({ code: "11" }) })).status).toBe(403);
    as(["STOREKEEPER"]);
    expect((await toggleFormRoute(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), { params: Promise.resolve({ code: "11" }) })).status).toBe(200);
    expect((await toggleFormRoute(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ active: "yes" }) }), { params: Promise.resolve({ code: "11" }) })).status).toBe(400);
    expect((await toggleFormRoute(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), { params: Promise.resolve({ code: "99" }) })).status).toBe(404);
    const visit = await newVisit({ treatmentForm: "11" });
    expect(visit.treatmentForm).toBe("11");
    await expect(newVisit({ treatmentForm: "03" })).rejects.toThrow(/chưa được bật/);
    await expect(newVisit({ treatmentForm: "99" })).rejects.toThrow(/không có trong danh mục/);
    await expect(newVisit({ treatmentForm: "abc" })).rejects.toThrow(/không hợp lệ/);
    await toggleFormRoute(new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify({ active: false }) }), { params: Promise.resolve({ code: "11" }) });
    expect((await updateVisit(visit.id, full({ diagnosis: "x" }), doctorId, visits)).treatmentForm).toBe("11"); // giữ nguyên mã cũ dù đã tắt
    expect((await updateVisit(visit.id, full({ treatmentForm: null }), doctorId, visits)).treatmentForm).toBeNull();
    await expect(updateVisit(visit.id, full({ treatmentForm: "11" }), doctorId, visits)).rejects.toThrow(/chưa được bật/);
  });
});

describe("nhập và tìm mã bệnh ICD-10", () => {
  const csv = "Mã bệnh;Tên bệnh\nJ00;Viêm mũi họng cấp (cảm thường)\nj01 ;Viêm xoang cấp\nM54.5;Đau thắt lưng\nXYZ;Mã sai\nJ02;\nK29.7;Viêm dạ dày\n";

  it("nhập CSV chấm phẩy có tiêu đề tiếng Việt: chuẩn hóa mã, gán chương, bỏ dòng sai kèm lý do; nhập lại thì cập nhật", async () => {
    as(["STOREKEEPER"]);
    const response = await importIcdRoute(csvRequest(csv));
    expect(response.status).toBe(200);
    const report = (await response.json()).item;
    expect(report).toMatchObject({ added: 4, updated: 0, skipped: 2 });
    expect(report.errors.join(" ")).toMatch(/Dòng 5.*XYZ/);
    expect(report.errors.join(" ")).toMatch(/Dòng 6.*thiếu tên/);
    expect(await prisma.icd10Code.findUniqueOrThrow({ where: { code: "J01" } })).toMatchObject({ name: "Viêm xoang cấp", chapter: "X" });
    expect((await prisma.icd10Code.findUniqueOrThrow({ where: { code: "M54.5" } })).chapter).toBe("XIII");
    const again = (await (await importIcdRoute(csvRequest("Mã,Tên\nJ00,Viêm mũi họng cấp - đã sửa\n"))).json()).item;
    expect(again).toMatchObject({ added: 0, updated: 1 });
    expect((await prisma.icd10Code.findUniqueOrThrow({ where: { code: "J00" } })).name).toMatch(/đã sửa/);
    const summary = await getIcd10Summary(prisma);
    expect(summary.total).toBe(4);
    expect(summary.chapters.find((chapter) => chapter.chapter === "X")?.count).toBe(2);
  });

  it("nhập file không có tiêu đề (cột 1 là mã, cột 2 là tên); từ chối file trống, thiếu cột, không có dòng hợp lệ; chỉ người có catalog.manage", async () => {
    as(["DOCTOR"]);
    expect((await importIcdRoute(csvRequest("J00,Viêm"))).status).toBe(403);
    as(["STOREKEEPER"]);
    expect((await (await importIcdRoute(csvRequest("J00,Viêm mũi họng cấp\nJ01,Viêm xoang cấp"))).json()).item).toMatchObject({ added: 2, skipped: 0 });
    expect((await importIcdRoute(csvRequest(""))).status).toBe(400);
    expect((await importIcdRoute(csvRequest("Cột A,Cột B\nJ00,Viêm"))).status).toBe(400);
    expect((await importIcdRoute(csvRequest("Mã,Tên\nxx,yy"))).status).toBe(400);
    expect((await importIcdRoute(new Request("http://localhost/x", { method: "POST", body: new FormData() }))).status).toBe(400);
  });

  it("tìm theo đầu mã trước, rồi theo tên (không phân biệt hoa thường)", async () => {
    as(["STOREKEEPER"]);
    await importIcdRoute(csvRequest("Mã,Tên\nJ00,Viêm mũi họng cấp\nJ01,Viêm xoang cấp\nK29.7,Viêm dạ dày\nM54.5,Đau thắt lưng"));
    as(["DOCTOR"]);
    expect((await search("j0")).map((item) => item.code)).toEqual(["J00", "J01"]);
    expect((await search("viêm")).map((item) => item.code)).toEqual(["J00", "J01", "K29.7"]);
    expect((await search("ĐAU")).map((item) => item.code)).toEqual(["M54.5"]);
    expect(await search("")).toEqual([]);
  });
});

describe("chẩn đoán ICD-10 nhiều dòng của phiếu khám", () => {
  it("lưu theo thứ tự (dòng đầu là chính), chuẩn hóa mã; sửa thay toàn bộ, thiếu key giữ nguyên, rỗng xóa", async () => {
    const visit = await newVisit({ diagnoses: [{ icdCode: " j00 ", icdName: "Viêm mũi họng cấp", conclusion: "Do siêu vi" }, { icdCode: "M54.5", icdName: "Đau thắt lưng" }] });
    expect(visit.diagnoses).toEqual([{ icdCode: "J00", icdName: "Viêm mũi họng cấp", conclusion: "Do siêu vi" }, { icdCode: "M54.5", icdName: "Đau thắt lưng", conclusion: "" }]);
    expect((await updateVisit(visit.id, full({ diagnosis: "ghi chú" }), doctorId, visits)).diagnoses).toHaveLength(2);
    const replaced = await updateVisit(visit.id, full({ diagnoses: [{ icdCode: "K29.7", icdName: "Viêm dạ dày", conclusion: "" }] }), doctorId, visits);
    expect(replaced.diagnoses.map((item) => item.icdCode)).toEqual(["K29.7"]);
    expect((await updateVisit(visit.id, full({ diagnoses: [] }), doctorId, visits)).diagnoses).toEqual([]);
  });

  it("từ chối mã sai dạng, thiếu tên, trùng mã, quá 20 dòng", async () => {
    await expect(newVisit({ diagnoses: [{ icdCode: "ABC", icdName: "x" }] })).rejects.toThrow(/ICD-10 không hợp lệ/);
    await expect(newVisit({ diagnoses: [{ icdCode: "J00", icdName: " " }] })).rejects.toThrow(/tên bệnh/);
    await expect(newVisit({ diagnoses: [{ icdCode: "J00", icdName: "a" }, { icdCode: "j00", icdName: "b" }] })).rejects.toThrow(/trùng/);
    await expect(newVisit({ diagnoses: Array.from({ length: 21 }, (_item, index) => ({ icdCode: `A${String(index).padStart(2, "0")}`, icdName: "x" })) })).rejects.toThrow(/Tối đa 20/);
  });

  it("người không có quyền xem nhóm lâm sàng không thấy chẩn đoán ICD và hình thức điều trị", async () => {
    const visit = await newVisit({ treatmentForm: "02", diagnoses: [{ icdCode: "J00", icdName: "Viêm", conclusion: "" }] });
    const hidden = redactVisit({ ...visit, totalAmount: 0, paraclinicalAmount: 0, paraclinicalOpenOrders: 0, paraclinicalResultedOrders: 0 }, { clinical: false, paraclinical: true, prescription: true, billing: true, patientContact: true, hidden: ["clinical"] } as never);
    expect(hidden).toMatchObject({ treatmentForm: null, diagnoses: [] });
  });
});
