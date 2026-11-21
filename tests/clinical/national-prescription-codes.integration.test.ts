import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { upsertBy } from "@/server/shared/upsert";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { POST as reopenRoute } from "@/app/api/clinical/visits/[id]/reopen/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { isValidPrescriptionCode } from "@/shared/national-prescription";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const prescriptions = new PrismaPrescriptionRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const TODAY = new Date().toISOString().slice(0, 10);
let seq = 0;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const enable = () => upsertBy(prisma.nationalRxSettings, { id: 1 }, { id: 1, enabled: true, facilityInsuranceCode: "51001", facilityLinkCode: "CS1" }, { enabled: true });
async function newVisit() {
  seq += 1;
  const patient = await createPatient({ fullName: `BN mã đơn ${seq}`, gender: "Nữ", birthDate: "1988-01-01", birthYear: null, phoneRaw: `09000040${String(seq).padStart(2, "0")}`, address: null, notes: null }, doctorId, new PrismaPatientRepository(prisma), { idempotencyKey: `p-code-${seq}` });
  return createVisit({ patientId: patient.id, visitDate: TODAY }, doctorId, new PrismaVisitRepository(prisma), { idempotencyKey: `v-code-${seq}`, today: TODAY });
}
const med = (name: string, group: string) => prisma.medicine.create({ data: { name, unitBase: "PIECE", price: 1000, conversionUnit: 1, prescriptionGroup: group } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (route: typeof completeRoute, id: string, key: string, body: unknown = {}) => route(new Request("http://localhost/x", { method: "POST", headers: { "idempotency-key": key, "content-type": "application/json" }, body: JSON.stringify(body) }), params(id));

describe("liều có cấu trúc trên dòng toa", () => {
  it("lưu liều, giữ nguyên khi client cũ sửa dòng, xóa khi gửi null", async () => {
    const visit = await newVisit();
    const m = await med("Thuốc liều", "c");
    const created = await createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 2, dosePerTime: "0.5", timesPerDay: 2, days: 7 }, doctorId, prescriptions);
    expect(created.lines[0]).toMatchObject({ dosePerTime: 0.5, timesPerDay: 2, days: 7 });
    const line = created.lines[0];
    const oldClient = await prescriptions.updateLine(visit.id, line.id, { medicineId: m.id, quantityBase: 3, notes: "" }, doctorId);
    expect(oldClient.lines[0]).toMatchObject({ quantityBase: 3, dosePerTime: 0.5, timesPerDay: 2, days: 7 });
    const cleared = await prescriptions.updateLine(visit.id, line.id, { medicineId: m.id, quantityBase: 3, notes: "", dosePerTime: null, timesPerDay: null, days: null }, doctorId);
    expect(cleared.lines[0]).toMatchObject({ dosePerTime: null, timesPerDay: null, days: null });
  });
  it("từ chối liều không hợp lệ", async () => {
    const visit = await newVisit();
    const m = await med("Thuốc liều sai", "c");
    await expect(createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 1, dosePerTime: 0 }, doctorId, prescriptions)).rejects.toThrow(/lớn hơn 0/);
    await expect(createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 1, dosePerTime: 1.234 }, doctorId, prescriptions)).rejects.toThrow(/2 chữ số/);
    await expect(createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 1, timesPerDay: 2.5 }, doctorId, prescriptions)).rejects.toThrow(/số nguyên/);
  });
});

describe("lịch uống theo buổi, bữa ăn, khi cần", () => {
  it("lưu lịch theo buổi (xóa liều đều), bữa ăn, khi cần; nhập lại liều đều thì xóa lịch; client cũ không xóa nhầm", async () => {
    const visit = await newVisit();
    const m = await med("Thuốc lịch", "c");
    const created = await createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 15, doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "evening", dose: 2 }], days: 5, mealRelation: "AFTER" }, doctorId, prescriptions);
    expect(created.lines[0]).toMatchObject({ doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "evening", dose: 2 }], mealRelation: "AFTER", asNeeded: false, dosePerTime: null, timesPerDay: null, days: 5 });
    const id = created.lines[0].id;
    // Client cũ chỉ gửi số lượng + ghi chú: giữ nguyên lịch, bữa ăn.
    const old = await prescriptions.updateLine(visit.id, id, { medicineId: m.id, quantityBase: 12, notes: "" }, doctorId);
    expect(old.lines[0]).toMatchObject({ doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "evening", dose: 2 }], mealRelation: "AFTER", quantityBase: 12 });
    // Nhập liều đều thì lịch bị xóa.
    const uniform = await prescriptions.updateLine(visit.id, id, { medicineId: m.id, quantityBase: 12, notes: "", dosePerTime: 1, timesPerDay: 3 }, doctorId);
    expect(uniform.lines[0]).toMatchObject({ doseSchedule: null, dosePerTime: 1, timesPerDay: 3 });
    // Chia theo buổi lại thì liều đều bị xóa; khi cần và xóa bữa ăn.
    const again = await prescriptions.updateLine(visit.id, id, { medicineId: m.id, quantityBase: 12, notes: "", doseSchedule: [{ slot: "noon", dose: 1 }], mealRelation: null, asNeeded: true }, doctorId);
    expect(again.lines[0]).toMatchObject({ doseSchedule: [{ slot: "noon", dose: 1 }], dosePerTime: null, timesPerDay: null, mealRelation: null, asNeeded: true });
    const cleared = await prescriptions.updateLine(visit.id, id, { medicineId: m.id, quantityBase: 12, notes: "", doseSchedule: null }, doctorId);
    expect(cleared.lines[0].doseSchedule).toBeNull();
  });

  it("từ chối lịch lẫn liều đều, buổi trùng, liều sai và quan hệ bữa ăn lạ", async () => {
    const visit = await newVisit();
    const m = await med("Thuốc lịch sai", "c");
    const base = { medicineId: m.id, quantityBase: 1 };
    await expect(createPrescriptionLine(visit.id, { ...base, doseSchedule: [{ slot: "morning", dose: 1 }], dosePerTime: 1 }, doctorId, prescriptions)).rejects.toThrow(/không dùng cả hai/);
    await expect(createPrescriptionLine(visit.id, { ...base, doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "morning", dose: 2 }] }, doctorId, prescriptions)).rejects.toThrow(/một lần/);
    await expect(createPrescriptionLine(visit.id, { ...base, doseSchedule: [{ slot: "morning", dose: 0 }] }, doctorId, prescriptions)).rejects.toThrow(/lớn hơn 0/);
    await expect(createPrescriptionLine(visit.id, { ...base, mealRelation: "XYZ" }, doctorId, prescriptions)).rejects.toThrow(/bữa ăn/);
  });

  it("payload quốc gia sinh cách dùng từ lịch và bữa ăn", async () => {
    const { previewNationalPrescriptions } = await import("@/server/integrations/national-rx/payload");
    await enable();
    const visit = await newVisit();
    const m = await med("Thuốc payload lịch", "c");
    await prisma.medicine.update({ where: { id: m.id }, data: { registrationNumber: "VD-9-19", activeIngredient: "X", prescribingUnit: "Viên", administrationRoute: "Uống" } });
    await createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 15, doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "afternoon", dose: 2 }], days: 5, mealRelation: "AFTER" }, doctorId, prescriptions);
    const preview = (await previewNationalPrescriptions(prisma, visit.id))!;
    expect(preview.orders[0].payload).toMatchObject({ thong_tin_don_thuoc: [{ so_luong: 15, cach_dung: "Uống sáng 1 viên, chiều 2 viên, sau ăn, trong 5 ngày" }] });
  });
});

describe("mã đơn thuốc quốc gia khi hoàn thành phiếu", () => {
  it("cờ tắt thì không cấp mã", async () => {
    const visit = await newVisit();
    const m = await med("Thuốc không mã", "c");
    await createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptions);
    expect((await post(completeRoute, visit.id, "c-off")).status).toBe(200);
    expect(await prisma.nationalPrescription.count()).toBe(0);
  });

  it("cấp một mã mỗi nhóm, gồm cả dòng mua ngoài; mở lại hủy mã cũ, hoàn thành lại cấp mã mới", async () => {
    await enable();
    const visit = await newVisit();
    const thuong = await med("Thuốc thường", "c");
    const gayNghien = await med("Thuốc gây nghiện", "n");
    await createPrescriptionLine(visit.id, { medicineId: thuong.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptions);
    await createPrescriptionLine(visit.id, { medicineId: gayNghien.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptions);
    expect((await post(completeRoute, visit.id, "c-1")).status).toBe(200);

    const first = await prisma.nationalPrescription.findMany({ orderBy: { groupCode: "asc" } });
    expect(first.map((row) => [row.groupCode, row.status])).toEqual([["c", "ACTIVE"], ["n", "ACTIVE"]]);
    for (const row of first) {
      expect(row.code).toHaveLength(14);
      expect(row.code.startsWith("51001")).toBe(true);
      expect(row.code.endsWith(`-${row.groupCode}`)).toBe(true);
      expect(isValidPrescriptionCode(row.code)).toBe(true);
    }

    // Gửi lại cùng khóa idempotency không cấp thêm mã.
    expect((await post(completeRoute, visit.id, "c-1")).status).toBe(200);
    expect(await prisma.nationalPrescription.count()).toBe(2);

    expect((await post(reopenRoute, visit.id, "r-1", { reason: "Sửa toa" })).status).toBe(200);
    expect((await prisma.nationalPrescription.findMany()).every((row) => row.status === "VOID" && row.voidedAt)).toBe(true);

    expect((await post(completeRoute, visit.id, "c-2")).status).toBe(200);
    const all = await prisma.nationalPrescription.findMany();
    expect(all).toHaveLength(4);
    expect(all.filter((row) => row.status === "ACTIVE")).toHaveLength(2);
    expect(new Set(all.map((row) => row.code)).size).toBe(4);
  });

  it("toa không có thuốc thì không cấp mã", async () => {
    await enable();
    const visit = await newVisit();
    expect((await post(completeRoute, visit.id, "c-empty")).status).toBe(200);
    expect(await prisma.nationalPrescription.count()).toBe(0);
  });
});

describe("xem trước đơn thuốc quốc gia và báo cáo thiếu dữ liệu", () => {
  it("cờ tắt thì không dựng đơn; bật thì báo thiếu dữ liệu rồi đủ dữ liệu thì sẵn sàng", async () => {
    const { previewNationalPrescriptions } = await import("@/server/integrations/national-rx/payload");
    const visit = await newVisit();
    const m = await med("Thuốc xem trước", "c");
    await createPrescriptionLine(visit.id, { medicineId: m.id, quantityBase: 1, dosePerTime: 1, timesPerDay: 2, days: 5 }, doctorId, prescriptions);

    expect(await previewNationalPrescriptions(prisma, visit.id)).toMatchObject({ enabled: false, orders: [] });
    expect(await previewNationalPrescriptions(prisma, "00000000-0000-4000-8000-000000000000")).toMatchObject({ enabled: false });

    await enable();
    const missing = (await previewNationalPrescriptions(prisma, visit.id))!;
    expect(missing.orders).toHaveLength(1);
    expect(missing.orders[0]).toMatchObject({ group: "c", code: null, ready: false });
    const text = missing.orders[0].issues.map((issue) => issue.message).join("|");
    expect(text).toContain("số đăng ký");
    expect(text).toContain("mã liên thông");
    expect(text).toContain("ICD-10");

    await prisma.medicine.update({ where: { id: m.id }, data: { registrationNumber: "VD-12345-19", activeIngredient: "Paracetamol", strength: "500mg", prescribingUnit: "Viên", administrationRoute: "Uống" } });
    await prisma.doctorAccount.update({ where: { id: doctorId }, data: { nationalRxCode: "BS001", practiceLicenseNo: "CCHN1" } });
    await prisma.visitDiagnosis.create({ data: { visitId: visit.id, position: 0, icdCode: "J00", icdName: "Viêm mũi họng cấp", conclusion: "" } });
    await prisma.visit.update({ where: { id: visit.id }, data: { treatmentForm: "1" } });
    await prisma.patient.update({ where: { id: visit.patientId }, data: { address: "Hà Nội" } });
    const ready = (await previewNationalPrescriptions(prisma, visit.id))!;
    expect(ready.orders[0].issues).toEqual([]);
    expect(ready.orders[0].payload).toMatchObject({ loai_don_thuoc: "c", hinh_thuc_dieu_tri: 1, signature: null, thong_tin_don_thuoc: [{ ma_thuoc: "VD-12345-19", so_luong: 1 }] });
  });

  it("báo cáo thiếu dữ liệu đếm thuốc, bệnh nhân thiếu ngày sinh và trẻ chưa có người giám hộ", async () => {
    const { getNationalRxDataGaps } = await import("@/server/integrations/national-rx/settings");
    await med("Thuốc thiếu", "c");
    await prisma.patient.create({ data: { patientCode: "GAP-1", fullName: "Không ngày sinh", gender: "UNKNOWN" } });
    await prisma.patient.create({ data: { patientCode: "GAP-2", fullName: "Bé 3 tuổi", gender: "MALE", birthDate: new Date("2023-11-12T00:00:00Z") } });
    await prisma.patient.create({ data: { patientCode: "GAP-3", fullName: "Bé 3 tuổi có giám hộ", gender: "MALE", birthDate: new Date("2023-11-12T00:00:00Z"), guardianName: "Mẹ", guardianPhone: "0912345678" } });
    await prisma.patient.create({ data: { patientCode: "GAP-4", fullName: "Người lớn", gender: "MALE", birthDate: new Date("1990-01-01T00:00:00Z") } });
    expect(await getNationalRxDataGaps(prisma, "2026-11-12")).toEqual({ medicines: 1, patientsWithoutBirthDate: 1, minorsWithoutGuardian: 1 });
  });
});
