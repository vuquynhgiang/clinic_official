import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as reopenRoute } from "@/app/api/clinical/visits/[id]/reopen/route";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { POST as cancelRoute } from "@/app/api/clinical/visits/[id]/cancel/route";
import { GET as bodySitesRoute } from "@/app/api/clinical/patients/[id]/body-sites/route";
import { PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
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
import { legacyDeduct } from "./legacy-dispense";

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
async function newVisit(extra: Record<string, unknown> = {}) {
  sequence += 1;
  const patient = await createPatient({ fullName: `Bệnh nhân mở lại ${sequence}`, gender: "Nữ", birthDate: "1988-01-01", birthYear: null, phoneRaw: `09000030${String(sequence).padStart(2, "0")}`, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `patient-reopen-${sequence}` });
  return createVisit({ patientId: patient.id, visitDate: TODAY, ...extra }, doctorId, visitRepository, { idempotencyKey: `visit-reopen-${sequence}`, today: TODAY });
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

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (route: typeof completeRoute, visitId: string, key: string | null, body: unknown = {}) => route(new Request("http://localhost/x", { method: "POST", headers: key ? { "idempotency-key": key, "content-type": "application/json" } : {}, body: JSON.stringify(body) }), params(visitId));
let counter = 0;
const complete = (visitId: string, key = `c-${++counter}`) => post(completeRoute, visitId, key);
const reopen = (visitId: string, reason: unknown = "Nhập nhầm số lượng", key: string | null = `r-${++counter}`) => post(reopenRoute, visitId, key, { reason });
const qty = async (stockId: string) => (await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stockId } })).qtyOnHand;
const status = async (visitId: string) => {
  const visit = await prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { prescription: true } });
  return { visit: visit.status, prescription: visit.prescription?.status };
};

describe("Mở lại phiếu khám đã hoàn thành để chỉnh sửa", () => {
  it("toa mới: mở lại không đụng kho, đưa phiếu và toa về nháp, sửa được rồi hoàn thành lại", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc mở lại", 2000);
    const line = (await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 5 }, doctorId, prescriptionRepository)).lines[0];
    const stock = await addStock(med.id, "LOT-R", isoDate(60), 10, "LOC-R");
    expect((await complete(visit.id)).status).toBe(200);
    expect(await qty(stock.id)).toBe(10);

    const response = await reopen(visit.id);
    expect(response.status).toBe(200);
    expect((await response.json()).item).toMatchObject({ totalRestoredBase: 0, reason: "Nhập nhầm số lượng" });
    expect(await qty(stock.id)).toBe(10);
    expect(await status(visit.id)).toEqual({ visit: "DRAFT", prescription: "DRAFT" });
    const row = await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } });
    expect(row).toMatchObject({ reopenReason: "Nhập nhầm số lượng", cancelReason: null });
    expect(row.reopenedAt).toBeInstanceOf(Date);

    // Sửa được phiếu và toa sau khi mở lại.
    const update = await updateVisitRoute(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ patientId: visit.patientId, visitDate: TODAY, diagnosis: "Đã chỉnh sửa" }) }), params(visit.id));
    expect(update.status).toBe(200);
    const edited = await prescriptionRepository.updateLine(visit.id, line.id, { medicineId: med.id, quantityBase: 3, notes: "" }, doctorId);
    expect(edited.totalAmount).toBe(6000);

    expect((await complete(visit.id)).status).toBe(200);
    expect(await qty(stock.id)).toBe(10);
    expect(await status(visit.id)).toEqual({ visit: "CONFIRMED", prescription: "CONFIRMED" });
    expect((await getPrescription(visit.id, prescriptionRepository)).totalAmount).toBe(6000);
  });

  it("toa cũ: mở lại hoàn kho đã trừ, toa trở thành toa mới (không còn tính tiền cùng phiếu); chu kỳ nhiều lần không hoàn trùng", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc chu kỳ");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 4 }, doctorId, prescriptionRepository);
    const stock = await addStock(med.id, "LOT-C", isoDate(60), 10, "LOC-C");

    await complete(visit.id);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: stock.id, quantity: 4 }]);
    expect(await qty(stock.id)).toBe(6);
    expect((await prisma.prescription.findUniqueOrThrow({ where: { visitId: visit.id } })).billedWithVisit).toBe(true);
    const response = await reopen(visit.id);
    expect((await response.json()).item).toMatchObject({ totalRestoredBase: 4 });
    expect(await qty(stock.id)).toBe(10);
    expect((await prisma.prescription.findUniqueOrThrow({ where: { visitId: visit.id } })).billedWithVisit).toBe(false);

    // Hoàn thành lại theo quy trình mới: không trừ kho; mở lại tiếp không còn gì để hoàn.
    await complete(visit.id);
    expect(await qty(stock.id)).toBe(10);
    const second = await reopen(visit.id);
    expect((await second.json()).item).toMatchObject({ totalRestoredBase: 0 });
    await expect(prisma.inventoryLedger.count({ where: { type: "XUAT", medicineId: med.id } })).resolves.toBe(1);
    expect((await prisma.inventoryLedger.findMany({ where: { type: "NHAP", medicineId: med.id } })).map((entry) => entry.qtyDelta)).toEqual([4]);
  });

  it("sổ kho append-only: bút toán xuất cũ giữ nguyên, có audit không chứa lý do", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc audit");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 2 }, doctorId, prescriptionRepository);
    const { id: stockId } = await addStock(med.id, "LOT-A", isoDate(60), 5, "LOC-A");
    await complete(visit.id);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId, quantity: 2 }]);
    const before = await prisma.inventoryLedger.findMany({ where: { type: "XUAT" } });
    await reopen(visit.id, "Lý do riêng tư không được vào audit");
    const after = await prisma.inventoryLedger.findMany({ where: { type: "XUAT" } });
    expect(after.map((entry) => [entry.id, entry.qtyDelta])).toEqual(before.map((entry) => [entry.id, entry.qtyDelta]));
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_REOPENED", objectId: visit.id } });
    expect(audit.metadata).toMatchObject({ totalRestoredBase: 2, restoredLineCount: 1 });
    expect(JSON.stringify(audit.metadata)).not.toContain("riêng tư");
  });

  it("cần lý do, chỉ mở lại phiếu hoàn thành, không mở phiếu đã hủy", async () => {
    const visit = await newVisit();
    expect((await reopen(visit.id)).status).toBe(409);
    await complete(visit.id);
    expect((await reopen(visit.id, "  ")).status).toBe(400);
    expect((await reopen(visit.id, null)).status).toBe(400);
    expect((await reopen(visit.id, "Lý do", null)).status).toBe(400);
    expect(await status(visit.id)).toMatchObject({ visit: "CONFIRMED" });

    expect((await post(cancelRoute, visit.id, "cancel-1", { reason: "Hủy hẳn" })).status).toBe(200);
    expect((await reopen(visit.id)).status).toBe(409);
    expect(await status(visit.id)).toMatchObject({ visit: "CANCELLED" });
  });

  it("idempotency: cùng khóa mở lại trả kết quả cũ, không hoàn kho lần hai", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc idem");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 3 }, doctorId, prescriptionRepository);
    const stock = await addStock(med.id, "LOT-I", isoDate(60), 8, "LOC-I");
    await complete(visit.id);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: stock.id, quantity: 3 }]);
    expect(await qty(stock.id)).toBe(5);
    expect((await reopen(visit.id, "Sai", "reopen-same")).status).toBe(200);
    expect((await reopen(visit.id, "Sai", "reopen-same")).status).toBe(200);
    expect(await qty(stock.id)).toBe(8);
    await expect(prisma.inventoryLedger.count({ where: { type: "NHAP", medicineId: med.id } })).resolves.toBe(1);
  });

  it("gọi lại khóa hoàn thành cũ sau khi mở lại bị từ chối, không giả vờ đã trừ kho", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc khóa cũ");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 2 }, doctorId, prescriptionRepository);
    const stock = await addStock(med.id, "LOT-K", isoDate(60), 6, "LOC-K");
    await complete(visit.id, "old-complete-key");
    await reopen(visit.id);
    const replay = await complete(visit.id, "old-complete-key");
    expect(replay.status).toBe(409);
    expect(await qty(stock.id)).toBe(6);
    expect(await status(visit.id)).toMatchObject({ visit: "DRAFT" });
  });

  it("phiếu đang mở lại (nháp) không có trong lịch sử vị trí; hoàn thành lại thì có", async () => {
    const visit = await newVisit({ bodySites: [{ regionCode: "KNEE", side: "LEFT" }] });
    const history = async () => (await (await bodySitesRoute(new Request("http://localhost/x"), params(visit.patientId))).json()).items;
    await complete(visit.id);
    expect(await history()).toHaveLength(1);
    await reopen(visit.id);
    expect(await history()).toEqual([]);
    await complete(visit.id);
    expect(await history()).toHaveLength(1);
  });
});
