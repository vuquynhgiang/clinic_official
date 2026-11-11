import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const enable = () => prisma.nationalRxSettings.upsert({ where: { id: 1 }, create: { id: 1, enabled: true, facilityInsuranceCode: "51001", facilityLinkCode: "CS1" }, update: { enabled: true } });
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
