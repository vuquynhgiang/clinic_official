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
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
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

// Dời hạn thêm 365 ngày: lô ≤ 90 ngày tới hạn buộc kê "mua ngoài" (prescription-expiry); giữ nguyên thứ tự hạn để FEFO vẫn được kiểm tra.
async function addStock(medicineId: string, lotNumber: string, expiry: string, quantity: number, locationCode: string) {
  const location = await prisma.location.create({ data: { code: locationCode, warehouse: `Kho ${locationCode}`, storageType: "THUONG" } });
  const lot = await prisma.lot.create({ data: { medicineId, lotNumber, expiredDate: new Date(Date.parse(`${expiry}T00:00:00.000Z`) + 365 * 86_400_000), firstReceivedDate: new Date(`${isoDate(-30)}T00:00:00.000Z`) } });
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

describe("Hoàn thành phiếu khám: chốt phiếu, không trừ kho, không tính tiền thuốc", () => {
  it("chốt phiếu và toa; kho không đổi, không có bút toán xuất, tiền toa không vào tiền phải thu", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc A", 2000);
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 5 }, doctorId, prescriptionRepository);
    const early = await addStock(med.id, "LOT-EARLY", isoDate(20), 3, "LOC-1");
    const late = await addStock(med.id, "LOT-LATE", isoDate(90), 10, "LOC-2");

    const response = await call(visit.id);
    expect(response.status).toBe(200);
    expect((await response.json()).item).toMatchObject({ visitId: visit.id });
    expect(await state(visit.id)).toEqual({ visit: "CONFIRMED", prescription: "CONFIRMED", total: 10000 });
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: early.id } })).qtyOnHand).toBe(3);
    expect((await prisma.stockByLocation.findUniqueOrThrow({ where: { id: late.id } })).qtyOnHand).toBe(10);
    await expect(prisma.inventoryLedger.count({ where: { type: "XUAT" } })).resolves.toBe(0);
    expect(await prisma.prescription.findUniqueOrThrow({ where: { visitId: visit.id } })).toMatchObject({ billedWithVisit: false });
    const [amount] = await prisma.$queryRaw<Array<{ amount_due: number; prescription_amount: number }>>`SELECT amount_due, prescription_amount FROM visit_amounts WHERE visit_id = ${visit.id}::uuid`;
    expect(amount).toMatchObject({ prescription_amount: 0, amount_due: 0 });
    expect((await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_COMPLETED", objectId: visit.id } })).metadata).toMatchObject({ lineCount: 1 });
  });

  it("thiếu tồn không chặn việc hoàn thành (chỉ chặn khi bán thuốc ở quầy dược)", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc hết hàng");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 50 }, doctorId, prescriptionRepository);
    await addStock(med.id, "LOT-S", isoDate(60), 1, "LOC-S");
    expect((await call(visit.id)).status).toBe(200);
    expect(await state(visit.id)).toMatchObject({ visit: "CONFIRMED", prescription: "CONFIRMED" });
  });

  it("sửa dòng toa mà không gửi externalPurchase thì giữ nguyên cờ (dữ liệu cũ)", async () => {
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

  it("idempotency: cùng khóa trả lại kết quả cũ; khóa khác sau khi hoàn thành là xung đột", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc B");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 4 }, doctorId, prescriptionRepository);
    expect((await call(visit.id, "same-key")).status).toBe(200);
    expect((await call(visit.id, "same-key")).status).toBe(200);
    expect((await call(visit.id, "other-key")).status).toBe(409);
    await expect(prisma.inventoryLedger.count()).resolves.toBe(0);
  });

  it("toa rỗng vẫn hoàn thành được", async () => {
    const empty = await newVisit();
    expect((await call(empty.id)).status).toBe(200);
    expect(await state(empty.id)).toMatchObject({ visit: "CONFIRMED", prescription: "CONFIRMED", total: 0 });
  });

  it("sau khi hoàn thành: không sửa được phiếu và không thêm dòng toa", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc D");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 1 }, doctorId, prescriptionRepository);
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
