import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as cancelRoute } from "@/app/api/clinical/visits/[id]/cancel/route";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { GET as deductionsRoute } from "@/app/api/clinical/visits/[id]/stock-deductions/route";
import { GET as bodySitesRoute } from "@/app/api/clinical/patients/[id]/body-sites/route";
import { PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { PrismaRevisitReminderRepository } from "@/server/reminders/adapters/prisma-revisit-reminder-repository";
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
  const patient = await createPatient({ fullName: `Bệnh nhân hủy ${sequence}`, gender: "Nam", birthDate: "1985-01-01", birthYear: null, phoneRaw: `09000020${String(sequence).padStart(2, "0")}`, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `patient-cancel-${sequence}` });
  return createVisit({ patientId: patient.id, visitDate: TODAY, ...extra }, doctorId, visitRepository, { idempotencyKey: `visit-cancel-${sequence}`, today: TODAY });
}

async function medicine(name: string, price = 1000) {
  return prisma.medicine.create({ data: { name, unitBase: "PIECE", price, conversionUnit: 1 } });
}

// Dời hạn thêm 365 ngày: lô ≤ 90 ngày tới hạn buộc kê "mua ngoài" (prescription-expiry); giữ nguyên thứ tự hạn để FEFO vẫn được kiểm tra.
async function addStock(medicineId: string, lotNumber: string, expiry: string, quantity: number, locationCode: string) {
  const location = await prisma.location.create({ data: { code: locationCode, warehouse: `Kho ${locationCode}`, storageType: "THUONG" } });
  const lot = await prisma.lot.create({ data: { medicineId, lotNumber, expiredDate: new Date(Date.parse(`${expiry}T00:00:00.000Z`) + 365 * 86_400_000), firstReceivedDate: new Date(`${isoDate(-30)}T00:00:00.000Z`) } });
  const stock = await prisma.stockByLocation.create({ data: { medicineId, lotId: lot.id, locationId: location.id, qtyOnHand: quantity } });
  return { stock, location, lot };
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const complete = (visitId: string, key = `complete-${Math.random()}`, body: unknown = {}) => completeRoute(new Request("http://localhost/x", { method: "POST", headers: { "idempotency-key": key, "content-type": "application/json" }, body: JSON.stringify(body) }), params(visitId));
const cancel = (visitId: string, reason: unknown = "Nhập nhầm thuốc", key: string | null = `cancel-${Math.random()}`) => cancelRoute(new Request("http://localhost/x", { method: "POST", headers: key ? { "idempotency-key": key, "content-type": "application/json" } : {}, body: JSON.stringify({ reason }) }), params(visitId));
const qty = async (stockId: string) => (await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stockId } })).qtyOnHand;

describe("Hủy phiếu khám đã hoàn thành và hoàn kho", () => {
  it("toa theo quy trình cũ: hoàn đúng lô và vị trí đã xuất bằng bút toán mới, giữ nguyên bút toán xuất cũ", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc hủy A", 2000);
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 5 }, doctorId, prescriptionRepository);
    const first = await addStock(med.id, "LOT-1", isoDate(20), 3, "LOC-1");
    const second = await addStock(med.id, "LOT-2", isoDate(90), 10, "LOC-2");
    expect((await complete(visit.id)).status).toBe(200);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: first.stock.id, quantity: 3 }, { stockId: second.stock.id, quantity: 2 }]);
    expect(await qty(first.stock.id)).toBe(0);
    expect(await qty(second.stock.id)).toBe(8);
    const exportedBefore = await prisma.inventoryLedger.findMany({ where: { type: "XUAT" }, orderBy: { performedAt: "asc" } });

    const response = await cancel(visit.id, "Nhập nhầm thuốc");
    expect(response.status).toBe(200);
    expect((await response.json()).item).toMatchObject({ totalRestoredBase: 5, reason: "Nhập nhầm thuốc" });
    expect(await qty(first.stock.id)).toBe(3);
    expect(await qty(second.stock.id)).toBe(10);

    const row = await prisma.visit.findUniqueOrThrow({ where: { id: visit.id }, include: { prescription: true } });
    expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "Nhập nhầm thuốc", cancelledBy: doctorId });
    expect(row.cancelledAt).toBeInstanceOf(Date);
    expect(row.prescription?.status).toBe("CANCELLED");

    const exportedAfter = await prisma.inventoryLedger.findMany({ where: { type: "XUAT" }, orderBy: { performedAt: "asc" } });
    expect(exportedAfter.map((entry) => [entry.id, entry.qtyDelta])).toEqual(exportedBefore.map((entry) => [entry.id, entry.qtyDelta]));
    const restores = await prisma.inventoryLedger.findMany({ where: { type: "NHAP", medicineId: med.id } });
    expect(restores.map((entry) => entry.qtyDelta).sort((a, b) => a - b)).toEqual([2, 3]);
    expect(restores.every((entry) => entry.reason?.includes("Nhập nhầm thuốc"))).toBe(true);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_CANCELLED", objectId: visit.id } });
    expect(audit.metadata).toMatchObject({ totalRestoredBase: 5, restoredLineCount: 2 });
    expect(JSON.stringify(audit.metadata)).not.toContain("Nhập nhầm");
  });

  it("chỉ phiếu đã hoàn thành mới hủy được; cần lý do; chỉ hủy một lần", async () => {
    const visit = await newVisit();
    const draft = await cancel(visit.id);
    expect(draft.status).toBe(409);
    expect((await complete(visit.id)).status).toBe(200);

    expect((await cancel(visit.id, "   ")).status).toBe(400);
    expect((await cancel(visit.id, null)).status).toBe(400);
    expect((await cancel(visit.id, "Lý do", null)).status).toBe(400);
    expect((await cancel(visit.id, "x".repeat(501))).status).toBe(400);
    expect(await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).toMatchObject({ status: "CONFIRMED" });

    expect((await cancel(visit.id, "Hủy lần 1", "key-1")).status).toBe(200);
    expect((await cancel(visit.id, "Hủy lần 2", "key-2")).status).toBe(409);
  });

  it("idempotency: gọi lại cùng khóa trả kết quả cũ và không hoàn kho lần hai", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc idempotent");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 4 }, doctorId, prescriptionRepository);
    const { stock } = await addStock(med.id, "LOT-I", isoDate(60), 10, "LOC-I");
    await complete(visit.id);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: stock.id, quantity: 4 }]);
    expect(await qty(stock.id)).toBe(6);
    expect((await cancel(visit.id, "Sai", "same-key")).status).toBe(200);
    expect((await cancel(visit.id, "Sai", "same-key")).status).toBe(200);
    expect(await qty(stock.id)).toBe(10);
    await expect(prisma.inventoryLedger.count({ where: { type: "NHAP", medicineId: med.id } })).resolves.toBe(1);
  });

  it("toa cũ: hoàn lại đúng từng vị trí và vẫn hoàn được khi vị trí đã ngừng dùng", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc nhiều vị trí");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 6 }, doctorId, prescriptionRepository);
    const a = await addStock(med.id, "LOT-A", isoDate(10), 10, "LOC-A");
    const b = await addStock(med.id, "LOT-B", isoDate(90), 10, "LOC-B");
    expect((await complete(visit.id)).status).toBe(200);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: a.stock.id, quantity: 2 }, { stockId: b.stock.id, quantity: 4 }]);
    expect([await qty(a.stock.id), await qty(b.stock.id)]).toEqual([8, 6]);

    await prisma.location.update({ where: { id: b.location.id }, data: { active: false } });
    expect((await cancel(visit.id)).status).toBe(200);
    expect([await qty(a.stock.id), await qty(b.stock.id)]).toEqual([10, 10]);
  });

  it("toa mới (không trừ kho lúc hoàn thành): hủy phiếu không đụng tới kho", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc toa mới");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 3 }, doctorId, prescriptionRepository);
    const { stock } = await addStock(med.id, "LOT-NEW", isoDate(60), 9, "LOC-NEW");
    await complete(visit.id);
    const response = await cancel(visit.id);
    expect(response.status).toBe(200);
    expect((await response.json()).item).toMatchObject({ totalRestoredBase: 0, restored: [] });
    expect(await qty(stock.id)).toBe(9);
    await expect(prisma.inventoryLedger.count()).resolves.toBe(0);
  });

  it("dòng mua ngoài hoặc toa rỗng: hủy được, không có gì để hoàn", async () => {
    const visit = await newVisit();
    const med = await medicine("Mua ngoài");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 1, externalPurchase: true }, doctorId, prescriptionRepository);
    await complete(visit.id);
    const response = await cancel(visit.id);
    expect(response.status).toBe(200);
    expect((await response.json()).item).toMatchObject({ totalRestoredBase: 0, restored: [] });
    await expect(prisma.inventoryLedger.count()).resolves.toBe(0);
  });

  it("toa cũ: khóa phiếu đã hủy, liệt kê phần đã xuất rồi báo đã hoàn kho", async () => {
    const visit = await newVisit();
    const med = await medicine("Thuốc liệt kê");
    await createPrescriptionLine(visit.id, { medicineId: med.id, quantityBase: 2 }, doctorId, prescriptionRepository);
    const { stock: legacyStock } = await addStock(med.id, "LOT-L", isoDate(60), 5, "LOC-L");
    await complete(visit.id);
    await legacyDeduct(prisma, visit.id, doctorId, [{ stockId: legacyStock.id, quantity: 2 }]);

    const before = await (await deductionsRoute(new Request("http://localhost/x"), params(visit.id))).json();
    expect(before).toMatchObject({ restored: false, items: [{ medicineName: "Thuốc liệt kê", locationCode: "LOC-L", lotNumber: "LOT-L", quantityBase: 2 }] });
    await cancel(visit.id);
    const after = await (await deductionsRoute(new Request("http://localhost/x"), params(visit.id))).json();
    expect(after).toEqual({ items: [], restored: true });

    const update = await updateVisitRoute(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ patientId: visit.patientId, visitDate: TODAY, diagnosis: "Sửa sau hủy" }) }), params(visit.id));
    expect(update.status).toBe(409);
  });

  it("phiếu đã hủy không còn trong lịch sử vị trí và không còn lịch nhắc tái khám", async () => {
    const visit = await newVisit({ bodySites: [{ regionCode: "KNEE", side: "RIGHT" }], revisitDate: isoDate(7) });
    await complete(visit.id);
    const history = async () => (await (await bodySitesRoute(new Request("http://localhost/x"), params(visit.patientId))).json()).items;
    expect(await history()).toHaveLength(1);
    const reminders = new PrismaRevisitReminderRepository(prisma);
    expect((await reminders.listCandidates(TODAY)).map((item) => item.visitId)).toContain(visit.id);

    await cancel(visit.id);
    expect(await history()).toEqual([]);
    expect((await reminders.listCandidates(TODAY)).map((item) => item.visitId)).not.toContain(visit.id);
  });

  it("từ chối khi chưa đăng nhập", async () => {
    const visit = await newVisit();
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await cancel(visit.id)).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await deductionsRoute(new Request("http://localhost/x"), params(visit.id))).status).toBe(401);
  });
});
