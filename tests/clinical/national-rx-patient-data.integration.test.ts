import { randomUUID } from "node:crypto";
import { upsertBy } from "@/server/shared/upsert";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createLineRoute } from "@/app/api/clinical/visits/[id]/prescription/route";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient, getPatient, updatePatient } from "@/server/clinical/application/patient-service";
import { createVisit, updateVisit } from "@/server/clinical/application/visit-service";
import { nationalRxPrescribingBlockers } from "@/server/integrations/national-rx/prescribable";
import { clinicToday } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const patients = new PrismaPatientRepository(prisma);
const visits = new PrismaVisitRepository(prisma);
let doctorId = "";
let medicineId = "";

const base = { fullName: "Nguyễn Văn A", gender: "Nam", birthDate: "1990-01-01", birthYear: null, phoneRaw: "0900000001", address: null, notes: null };
let counter = 0;
const newPatient = (extra: Record<string, unknown> = {}) => createPatient({ ...base, fullName: `BN ${++counter}`, phoneRaw: `09000000${String(counter).padStart(2, "0")}`, ...extra }, doctorId, patients, { idempotencyKey: randomUUID() });
const newVisit = (patientId: string) => createVisit({ patientId, visitDate: clinicToday() }, doctorId, visits, { idempotencyKey: randomUUID(), today: clinicToday() });
const json = (body: unknown, key?: string) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
// `external`: dòng mua ngoài không trừ kho nên hoàn thành phiếu không cần tồn kho.
const addLine = (visitId: string, external = false) => createLineRoute(json({ medicineId, quantityBase: 1, externalPurchase: external }), ctx(visitId));
const enable = () => upsertBy(prisma.nationalRxSettings, { id: 1 }, { id: 1, enabled: true, facilityInsuranceCode: "51001", facilityLinkCode: "CS1" }, { enabled: true });
const yearsAgo = (years: number, months = 0) => {
  const now = new Date(`${clinicToday()}T00:00:00Z`);
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth() - months, Math.min(now.getUTCDate(), 28))).toISOString().slice(0, 10);
};

beforeEach(async () => {
  await resetTestDatabase(prisma);
  counter = 0;
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "BS", passwordHash: "h", isOwner: true } });
  doctorId = doctor.id;
  medicineId = (await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE", price: 1000, conversionUnit: 1 } })).id;
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s", isOwner: true, roles: [] });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("định danh, BHYT và người giám hộ của bệnh nhân", () => {
  it("lưu CCCD 12 số, mã định danh y tế 10 ký tự, thẻ BHYT (chuẩn hóa chữ hoa, bỏ khoảng trắng), người giám hộ", async () => {
    const created = await newPatient({ nationalId: " 001090012345 ", healthId: "ABC1234567", insuranceNumber: "hn 4 01 0123456789", guardianName: "Trần Thị B", guardianPhone: "0912345678", guardianAddress: "Hà Nội" });
    expect(created).toMatchObject({ nationalId: "001090012345", healthId: "ABC1234567", insuranceNumber: "HN4010123456789", guardianName: "Trần Thị B", guardianPhone: "0912345678", guardianAddress: "Hà Nội" });
    expect((await newPatient({ insuranceNumber: "0123456789" })).insuranceNumber).toBe("0123456789"); // thẻ mới
  });

  it("từ chối định dạng sai", async () => {
    await expect(newPatient({ nationalId: "12345" })).rejects.toThrow(/CCCD/);
    await expect(newPatient({ nationalId: "00109001234A" })).rejects.toThrow(/CCCD/);
    await expect(newPatient({ healthId: "123" })).rejects.toThrow(/định danh y tế/);
    await expect(newPatient({ insuranceNumber: "HN0010123456789" })).rejects.toThrow(/BHYT/);
    await expect(newPatient({ guardianName: "x".repeat(201) })).rejects.toThrow(/người giám hộ/);
  });

  it("sửa hồ sơ không gửi các trường này (client cũ, app mobile) thì giữ nguyên; gửi null hoặc chuỗi trống thì xóa", async () => {
    const created = await newPatient({ nationalId: "001090012345", guardianName: "Trần Thị B" });
    const oldClientUpdate = await updatePatient(created.id, { ...base, fullName: "Tên mới", phoneRaw: created.phoneRaw }, doctorId, patients);
    expect(oldClientUpdate).toMatchObject({ fullName: "Tên mới", nationalId: "001090012345", guardianName: "Trần Thị B" });
    const cleared = await updatePatient(created.id, { ...base, fullName: "Tên mới", phoneRaw: created.phoneRaw, nationalId: "", guardianName: null }, doctorId, patients);
    expect(cleared).toMatchObject({ nationalId: null, guardianName: null });
  });
});

describe("cân nặng theo lần khám", () => {
  it("lưu một chữ số thập phân (chấp nhận dấu phẩy), giữ khi sửa không gửi, xóa khi gửi null, kiểm tra khoảng", async () => {
    const patient = await newPatient();
    const visit = await createVisit({ patientId: patient.id, visitDate: clinicToday(), weightKg: "65,46" }, doctorId, visits, { idempotencyKey: randomUUID(), today: clinicToday() });
    expect(visit.weightKg).toBe(65.5);
    const full = { patientId: patient.id, visitDate: clinicToday() };
    expect((await updateVisit(visit.id, { ...full, diagnosis: "x" }, doctorId, visits)).weightKg).toBe(65.5);
    expect((await updateVisit(visit.id, { ...full, weightKg: 70 }, doctorId, visits)).weightKg).toBe(70);
    expect((await updateVisit(visit.id, { ...full, weightKg: null }, doctorId, visits)).weightKg).toBeNull();
    await expect(updateVisit(visit.id, { ...full, weightKg: 0 }, doctorId, visits)).rejects.toThrow(/Cân nặng/);
    await expect(updateVisit(visit.id, { ...full, weightKg: 501 }, doctorId, visits)).rejects.toThrow(/Cân nặng/);
    await expect(updateVisit(visit.id, { ...full, weightKg: "abc" }, doctorId, visits)).rejects.toThrow(/Cân nặng/);
  });
});

describe("chặn kê đơn thuốc quốc gia khi thiếu dữ liệu bệnh nhân", () => {
  it("tính năng tắt thì không chặn gì dù thiếu ngày sinh", async () => {
    const patient = await newPatient({ birthDate: null, birthYear: 1990 });
    const visit = await newVisit(patient.id);
    expect(await nationalRxPrescribingBlockers(prisma, patient.id)).toEqual([]);
    expect((await addLine(visit.id)).status).toBe(201);
  });

  it("bật: chỉ có năm sinh thì chặn thêm thuốc và hoàn thành phiếu có toa; phiếu không có thuốc vẫn hoàn thành được", async () => {
    const patient = await newPatient({ birthDate: null, birthYear: 1990 });
    const withDrugs = await newVisit(patient.id);
    const preRule = await addLine(withDrugs.id); // thêm trước khi bật để dựng tình huống toa đã có dòng
    expect(preRule.status).toBe(201);
    await enable();
    const blocked = await addLine(withDrugs.id);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toMatch(/ngày sinh đầy đủ/);
    const completeBlocked = await completeRoute(json({}, randomUUID()), ctx(withDrugs.id));
    expect(completeBlocked.status).toBe(409);
    expect((await completeBlocked.json()).error.message).toMatch(/ngày sinh đầy đủ/);
    const noDrugs = await newVisit(patient.id);
    expect((await completeRoute(json({}, randomUUID()), ctx(noDrugs.id))).status).toBe(200); // không có dòng thuốc thì không có đơn để gửi
  });

  it("bật: có ngày sinh đầy đủ (người lớn) thì kê và hoàn thành bình thường", async () => {
    await enable();
    const patient = await newPatient();
    const visit = await newVisit(patient.id);
    expect((await addLine(visit.id, true)).status).toBe(201);
    expect((await completeRoute(json({}, randomUUID()), ctx(visit.id))).status).toBe(200);
  });

  it("bật: trẻ dưới 72 tháng cần họ tên và số điện thoại người giám hộ; đủ thì kê được; đúng 72 tháng thì không cần", async () => {
    await enable();
    const child = await newPatient({ birthDate: yearsAgo(3) });
    const visit = await newVisit(child.id);
    const blockedBody = await (await addLine(visit.id)).json();
    expect(blockedBody.error.message).toMatch(/dưới 72 tháng tuổi/);
    await updatePatient(child.id, { ...base, birthDate: yearsAgo(3), fullName: child.fullName, phoneRaw: child.phoneRaw, guardianName: "Mẹ bé" }, doctorId, patients);
    expect((await addLine(visit.id)).status).toBe(409); // mới có tên, thiếu số điện thoại
    await updatePatient(child.id, { ...base, birthDate: yearsAgo(3), fullName: child.fullName, phoneRaw: child.phoneRaw, guardianName: "Mẹ bé", guardianPhone: "0912345678" }, doctorId, patients);
    expect((await addLine(visit.id)).status).toBe(201);
    const schoolAge = await newPatient({ birthDate: yearsAgo(6, 1) }); // hơn 72 tháng
    expect(await nationalRxPrescribingBlockers(prisma, schoolAge.id)).toEqual([]);
    expect((await getPatient(child.id, patients)).guardianPhone).toBe("0912345678");
  });
});
