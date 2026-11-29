import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
import { GET as expiryRoute } from "@/app/api/clinical/prescription-expiry/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine, updatePrescriptionLine } from "@/server/clinical/application/prescription-service";
import { medicineExpiryStatuses } from "@/server/clinical/application/prescription-expiry";
import { createVisit } from "@/server/clinical/application/visit-service";
import { clinicToday } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const patientRepository = new PrismaPatientRepository(prisma);
const visitRepository = new PrismaVisitRepository(prisma);
const prescriptionRepository = new PrismaPrescriptionRepository(prisma);
let doctorId = "";

const TODAY = clinicToday();
function day(offset: number): string {
  const date = new Date(`${TODAY}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s", isOwner: true, roles: [] });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

let sequence = 0;
async function medicineWithLots(name: string, lots: Array<{ expiry: string | null; qty: number }>) {
  sequence += 1;
  const medicine = await prisma.medicine.create({ data: { name, unitBase: "PIECE", price: 1000, conversionUnit: 1 } });
  const location = await prisma.location.create({ data: { code: `LOC-${sequence}`, warehouse: "Kho", storageType: "THUONG" } });
  for (const [index, lot] of lots.entries()) {
    const created = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: `L${sequence}-${index}`, expiredDate: lot.expiry ? new Date(`${lot.expiry}T00:00:00.000Z`) : null, firstReceivedDate: new Date(`${day(-30)}T00:00:00.000Z`) } });
    await prisma.stockByLocation.create({ data: { medicineId: medicine.id, lotId: created.id, locationId: location.id, qtyOnHand: lot.qty } });
  }
  return medicine;
}
async function visitWith(medicineId: string, externalPurchase: boolean) {
  sequence += 1;
  const patient = await createPatient({ fullName: `BN ${sequence}`, gender: "Nữ", birthDate: "1990-01-01", birthYear: null, phoneRaw: `09100000${String(sequence).padStart(2, "0")}`, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `p-exp-${sequence}` });
  const visit = await createVisit({ patientId: patient.id, visitDate: TODAY }, doctorId, visitRepository, { idempotencyKey: `v-exp-${sequence}`, today: TODAY });
  const prescription = await createPrescriptionLine(visit.id, { medicineId, quantityBase: 2, externalPurchase }, doctorId, prescriptionRepository);
  return { visit, patient, lineId: prescription.lines[0]!.id };
}
const save = (visitId: string, patientId: string) => updateVisitRoute(
  new Request(`http://localhost/api/clinical/visits/${visitId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId, visitDate: TODAY }) }),
  { params: Promise.resolve({ id: visitId }) },
);
const complete = (visitId: string) => completeRoute(
  new Request(`http://localhost/api/clinical/visits/${visitId}/complete`, { method: "POST", headers: { "idempotency-key": `c-${Math.random()}` } }),
  { params: Promise.resolve({ id: visitId }) },
);

describe("Kê toa: thuốc có lô quá hạn / sắp hết hạn phải mua ngoài", () => {
  it("đánh dấu theo mọi lô còn tồn: quá hạn = đỏ, ≤ 90 ngày = vàng; lô hết tồn hoặc hạn xa không tính", async () => {
    const expired = await medicineWithLots("Quá hạn", [{ expiry: day(-1), qty: 1 }, { expiry: day(400), qty: 50 }]); // còn lô tốt vẫn bị đánh dấu
    const near = await medicineWithLots("Sắp hết hạn", [{ expiry: day(90), qty: 3 }]);
    const fine = await medicineWithLots("Hạn xa", [{ expiry: day(91), qty: 5 }, { expiry: null, qty: 5 }]);
    const emptyOld = await medicineWithLots("Lô cũ đã hết", [{ expiry: day(-10), qty: 0 }, { expiry: day(300), qty: 5 }]);

    const flags = await medicineExpiryStatuses(prisma, undefined, TODAY);
    expect(flags.get(expired.id)).toEqual({ status: "EXPIRED", nearestExpiry: day(-1) });
    expect(flags.get(near.id)).toEqual({ status: "EXPIRING", nearestExpiry: day(90) });
    expect(flags.has(fine.id)).toBe(false);
    expect(flags.has(emptyOld.id)).toBe(false);

    const response = await expiryRoute(new Request(`http://localhost/api/clinical/prescription-expiry?medicineIds=${near.id},${fine.id},khong-hop-le`));
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([{ medicineId: near.id, status: "EXPIRING", nearestExpiry: day(90) }]);
  });

  it("không tích Mua ngoài thì không lưu và không hoàn thành được phiếu; tích rồi thì được", async () => {
    const near = await medicineWithLots("Amox sắp hết hạn", [{ expiry: day(30), qty: 10 }]);
    const { visit, patient, lineId } = await visitWith(near.id, false);

    const blockedSave = await save(visit.id, patient.id);
    expect(blockedSave.status).toBe(400);
    expect((await blockedSave.json()).error.message).toContain("Amox sắp hết hạn");
    expect((await complete(visit.id)).status).toBe(400);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).status).toBe("DRAFT");

    await updatePrescriptionLine(visit.id, lineId, { medicineId: near.id, quantityBase: 2, externalPurchase: true }, doctorId, prescriptionRepository);
    expect((await save(visit.id, patient.id)).status).toBe(200);
    expect((await complete(visit.id)).status).toBe(200);
  });

  it("thuốc không có lô gần hạn thì lưu bình thường dù không mua ngoài", async () => {
    const fine = await medicineWithLots("Para hạn xa", [{ expiry: day(365), qty: 10 }]);
    const { visit, patient } = await visitWith(fine.id, false);
    expect((await save(visit.id, patient.id)).status).toBe(200);
    expect((await complete(visit.id)).status).toBe(200);
  });
});
