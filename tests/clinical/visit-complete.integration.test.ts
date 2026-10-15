import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
import { POST as addLineRoute } from "@/app/api/clinical/visits/[id]/prescription/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine, getPrescription } from "@/server/clinical/application/prescription-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const patientRepository = new PrismaPatientRepository(prisma);
const visitRepository = new PrismaVisitRepository(prisma);
const prescriptionRepository = new PrismaPrescriptionRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});

afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

function isoDate(daysOffset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
}
const TODAY = isoDate(0);

let sequence = 0;
async function newVisit() {
  sequence += 1;
  const patient = await createPatient({ fullName: `Bệnh nhân ${sequence}`, gender: "Nữ", birthDate: "1990-01-01", birthYear: null, phoneRaw: `09000010${String(sequence).padStart(2, "0")}`, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `patient-complete-${sequence}` });
  return createVisit({ patientId: patient.id, visitDate: TODAY }, doctorId, visitRepository, { idempotencyKey: `visit-complete-${sequence}`, today: TODAY });
}

async function medicine(name: string, price = 1000) {
  return prisma.medicine.create({ data: { name, unitBase: "PIECE", price, conversionUnit: 1 } });
}

async function addStock(medicineId: string, lotNumber: string, expiry: string, quantity: number, locationCode: string) {
  const location = await prisma.location.create({ data: { code: locationCode, warehouse: `Kho ${locationCode}`, storageType: "THUONG" } });
  const lot = await prisma.lot.create({ data: { medicineId, lotNumber, expiredDate: new Date(`${expiry}T00:00:00.000Z`), firstReceivedDate: new Date(`${isoDate(-30)}T00:00:00.000Z`) } });
  return prisma.stockByLocation.create({ data: { medicineId, lotId: lot.id, locationId: location.id, qtyOnHand: quantity } });
}

const call = (visitId: string, key: string | null = `complete-${Math.random()}`, body: unknown = {}) => completeRoute(
  new Request(`http://localhost/api/clinical/visits/${visitId}/complete`, { method: "POST", headers: key ? { "idempotency-key": key, "content-type": "application/json" } : {}, body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: visitId }) },
);

async function state(visitId: string) {
  const visit = await prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { prescription: true } });
  return { visit: visit.status, prescription: visit.prescription?.status, total: visit.prescription?.totalAmount };
}

describe("Hoàn thành phiếu khám và trừ tồn kho", () => {
  it("chốt phiếu và trừ kho theo FEFO trong cùng một giao dịch", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc A", 2000);
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 5 }, doctorId, prescriptionRepository);
    const early = await addStock(med.id, "LOT-EARLY", isoDate(20), 3, "LOC-1");
    const late = await addStock(med.id, "LOT-LATE", isoDate(90), 10, "LOC-2");

    const response = await call(visit.id);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.item.preview).toMatchObject({ fullyAvailable: true, totalAllocatedBase: 5 });
    expect(await state(visit.id)).toEqual({ visit: "CONFIRMED", prescription: "CONFIRMED", total: 10000 });
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: early.id } })).qtyOnHand).toBe(0);
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: late.id } })).qtyOnHand).toBe(8);
    const ledger = await prisma.inventoryLedger.findMany({ where: { medicineId: med.id, type: "XUAT" } });
    expect(ledger.map((entry) => entry.qtyDelta).sort((a, b) => a - b)).toEqual([-3, -2]);
    expect((await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_COMPLETED", objectId: visit.id } })).metadata).toMatchObject({ stockLineCount: 1, externalLineCount: 0 });
  });

  it("dòng mua ngoài không trừ kho và không tính vào tiền toa", async () => {
    const visit = await newVisit();
    const inClinic = await medicine("Thuốc trong phòng khám", 2000);
    const outside = await medicine("Thuốc mua ngoài", 5000);
    await createPrescriptionLine(visit.id, { medicineId: inClinic.id, quantityBase: 2 }, doctorId, prescriptionRepository);
    await createPrescriptionLine(visit.id, { medicineId: outside.id, quantityBase: 3, externalPurchase: true }, doctorId, prescriptionRepository);
    await addStock(inClinic.id, "LOT-IN", isoDate(60), 10, "LOC-IN");
    const outsideStock = await addStock(outside.id, "LOT-OUT", isoDate(60), 7, "LOC-OUT");

    const rx = await getPrescription(visit.id, prescriptionRepository);
    expect(rx.totalAmount).toBe(4000);
    expect(rx.lines.find((line) => line.medicineId === outside.id)).toMatchObject({ externalPurchase: true, lineAmount: 0 });

    expect((await call(visit.id)).status).toBe(200);
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: outsideStock.id } })).qtyOnHand).toBe(7);
    await expect(prisma.inventoryLedger.count({ where: { medicineId: outside.id } })).resolves.toBe(0);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).serviceFee).toBe(0);
    expect(await state(visit.id)).toMatchObject({ visit: "CONFIRMED", total: 4000 });
  });

  it("thiếu tồn thì chặn: không trừ gì, phiếu vẫn là nháp; tích mua ngoài cho dòng thiếu thì hoàn thành được", async () => {
    const visit = await newVisit();
    const enough = await medicine("Thuốc đủ", 1000);
    const short = await medicine("Thuốc thiếu", 1000);
    await createPrescriptionLine(visit.id, { medicineId: enough.id, quantityBase: 2 }, doctorId, prescriptionRepository);
    const shortLine = (await createPrescriptionLine(visit.id, { medicineId: short.id, quantityBase: 5 }, doctorId, prescriptionRepository)).lines.find((line) => line.medicineId === short.id)!;
    const enoughStock = await addStock(enough.id, "LOT-E", isoDate(60), 10, "LOC-E");
    await addStock(short.id, "LOT-S", isoDate(60), 1, "LOC-S");

    const blocked = await call(visit.id);
    expect(blocked.status).toBeGreaterThanOrEqual(400);
    expect((await blocked.json()).error.code).toBe("INSUFFICIENT_STOCK");
    expect(await state(visit.id)).toMatchObject({ visit: "DRAFT", prescription: "DRAFT" });
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: enoughStock.id } })).qtyOnHand).toBe(10);
    await expect(prisma.inventoryLedger.count({ where: { type: "XUAT" } })).resolves.toBe(0);

    await prescriptionRepository.updateLine(visit.id, shortLine.id, { medicineId: short.id, quantityBase: 5, notes: "", externalPurchase: true }, doctorId);
    expect((await call(visit.id)).status).toBe(200);
    expect(await state(visit.id)).toMatchObject({ visit: "CONFIRMED", prescription: "CONFIRMED" });
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: enoughStock.id } })).qtyOnHand).toBe(8);
  });

  it("sửa dòng toa mà không gửi externalPurchase thì giữ nguyên cờ mua ngoài", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc giữ cờ", 3000);
    const line = (await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptionRepository)).lines[0];
    const afterPartial = await prescriptionRepository.updateLine(visit.id, line.id, { medicineId: med.id, quantityBase: 2, notes: "đổi SL" } as never, doctorId);
    expect(afterPartial.lines[0]).toMatchObject({ quantityBase: 2, externalPurchase: true, lineAmount: 0 });
    expect(afterPartial.totalAmount).toBe(0);
    const cleared = await prescriptionRepository.updateLine(visit.id, line.id, { medicineId: med.id, quantityBase: 2, notes: "", externalPurchase: false }, doctorId);
    expect(cleared.lines[0]).toMatchObject({ externalPurchase: false, lineAmount: 6000 });
    expect(cleared.totalAmount).toBe(6000);
  });

  it("idempotency: cùng khóa trả lại kết quả cũ không trừ lần hai; khóa khác sau khi hoàn thành là xung đột", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc B");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 4 }, doctorId, prescriptionRepository);
    const stock = await addStock(med.id, "LOT-B", isoDate(60), 10, "LOC-B");

    expect((await call(visit.id, "same-key")).status).toBe(200);
    expect((await call(visit.id, "same-key")).status).toBe(200);
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stock.id } })).qtyOnHand).toBe(6);
    await expect(prisma.inventoryLedger.count({ where: { type: "XUAT" } })).resolves.toBe(1);
    expect((await call(visit.id, "other-key")).status).toBe(409);
  });

  it("toa rỗng hoặc chỉ có dòng mua ngoài vẫn hoàn thành được, không trừ kho", async () => {
    const empty = await newVisit();
    expect((await call(empty.id)).status).toBe(200);
    expect(await state(empty.id)).toMatchObject({ visit: "CONFIRMED", prescription: "CONFIRMED", total: 0 });

    const externalOnly = await newVisit();
    const med = await medicine("Chỉ mua ngoài");
    await createPrescriptionLine(externalOnly.id, { medicineId: med.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptionRepository);
    expect((await call(externalOnly.id)).status).toBe(200);
    await expect(prisma.inventoryLedger.count()).resolves.toBe(0);
  });

  it("phiếu nháp có toa đã trừ kho từ quy trình cũ chỉ chốt phiếu, không trừ lần hai", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc cũ");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 3 }, doctorId, prescriptionRepository);
    const stock = await addStock(med.id, "LOT-OLD", isoDate(60), 7, "LOC-OLD");
    await prisma.prescription.update({ where: { visitId: visit.id }, data: { status: "CONFIRMED" } });

    expect((await call(visit.id)).status).toBe(200);
    expect(await state(visit.id)).toMatchObject({ visit: "CONFIRMED", prescription: "CONFIRMED" });
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stock.id } })).qtyOnHand).toBe(7);
    await expect(prisma.inventoryLedger.count({ where: { type: "XUAT" } })).resolves.toBe(0);
  });

  it("tôn trọng lô chọn thủ công khác FEFO và từ chối phân bổ không khớp số lượng", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc C");
    const line = (await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 4 }, doctorId, prescriptionRepository)).lines[0];
    await addStock(med.id, "LOT-FIRST", isoDate(10), 10, "LOC-F");
    const second = await addStock(med.id, "LOT-SECOND", isoDate(90), 10, "LOC-G");

    const mismatched = await call(visit.id, "manual-bad", { allocations: [{ lineId: line.id, stockId: second.id, quantityBase: 3 }] });
    expect(mismatched.status).toBeGreaterThanOrEqual(400);
    expect(await state(visit.id)).toMatchObject({ visit: "DRAFT" });

    const ok = await call(visit.id, "manual-ok", { allocations: [{ lineId: line.id, stockId: second.id, quantityBase: 4 }] });
    expect(ok.status).toBe(200);
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: second.id } })).qtyOnHand).toBe(6);
  });

  it("sau khi hoàn thành: không sửa được phiếu và không thêm dòng toa", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc D");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 1 }, doctorId, prescriptionRepository);
    await addStock(med.id, "LOT-D", isoDate(60), 5, "LOC-D");
    expect((await call(visit.id)).status).toBe(200);

    const update = await updateVisitRoute(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ patientId: visit.patientId, visitDate: TODAY, diagnosis: "Sửa sau khi chốt" }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(update.status).toBe(409);
    const addLine = await addLineRoute(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ medicineId: med.id, quantityBase: 1 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(addLine.status).toBe(409);
  });

  it("từ chối khi chưa đăng nhập hoặc thiếu Idempotency-Key", async () => {
    const visit = await newVisit();
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await call(visit.id)).status).toBe(401);
    expect((await call(visit.id, null)).status).toBe(400);
    expect(await state(visit.id)).toMatchObject({ visit: "DRAFT" });
  });
});
