import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as previewRoute } from "@/app/api/clinical/visits/[id]/prescription/preview/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "./test-database";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaFefoPreviewRepository } from "@/server/inventory/adapters/prisma-fefo-preview-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
import { previewPrescription, type FefoPreviewRepository, type FefoStockCandidate } from "@/server/inventory/application/fefo-preview-service";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const patientRepository = new PrismaPatientRepository(prisma);
const visitRepository = new PrismaVisitRepository(prisma);
const prescriptionRepository = new PrismaPrescriptionRepository(prisma);
const previewRepository = new PrismaFefoPreviewRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});

afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

// Ngày nghiệp vụ "hôm nay" dùng xuyên suốt test, tính tương đối theo ngày chạy thực tế (không
// hardcode tuyệt đối) để test không trở thành time-bomb: các lô/visit bên dưới đặt hạn dùng
// và ngày khám tương đối quanh mốc này nên không bao giờ "hết hạn" so với ngày test tự khai báo,
// bất kể ngày chạy test trong tương lai xa đến đâu. previewRoute (route handler) vẫn dùng
// new Date() thật — nó luôn nằm SAU mốc TODAY này (vì TODAY lùi theo ngày chạy thật), nên các lô
// còn hạn tại TODAY vẫn còn hạn khi route handler chạy.
function isoDate(daysOffset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
}
const TODAY = isoDate(0);

async function seedVisitAndMedicine() {
  const patient = await createPatient({ fullName: "Nguyễn FEFO", gender: "Nữ", birthDate: "1990-01-01", birthYear: null, phoneRaw: "0900000088", address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: "patient-fefo" });
  const visit = await createVisit({ patientId: patient.id, visitDate: TODAY }, doctorId, visitRepository, { idempotencyKey: "visit-fefo", today: TODAY });
  const medicine = await prisma.medicine.create({ data: { name: "Thuốc FEFO", unitBase: "PIECE", price: 1000, conversionUnit: 1 } });
  return { visit, medicine };
}

async function addStock(medicineId: string, overrides: { lotNumber: string; expiry: string | null; firstReceived: string | null; quantity: number; locationCode: string; locationActive?: boolean }) {
  const location = await prisma.location.create({ data: { code: overrides.locationCode, warehouse: `Kho ${overrides.locationCode}`, storageType: "THUONG", active: overrides.locationActive ?? true } });
  const lot = await prisma.lot.create({ data: { medicineId, lotNumber: overrides.lotNumber, expiredDate: overrides.expiry ? new Date(`${overrides.expiry}T00:00:00.000Z`) : null, firstReceivedDate: overrides.firstReceived ? new Date(`${overrides.firstReceived}T00:00:00.000Z`) : null } });
  return prisma.stockByLocation.create({ data: { medicineId, lotId: lot.id, locationId: location.id, qtyOnHand: overrides.quantity } });
}

describe("FEFO prescription preview", () => {
  it("đủ tồn, chia lô theo FEFO tie-break và không trùng stock giữa các dòng", async () => {
    const { visit, medicine } = await seedVisitAndMedicine();
    const otherMedicine = await prisma.medicine.create({ data: { name: "Thuốc khác", unitBase: "PIECE", price: 700, conversionUnit: 1 } });
    await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 3 }, doctorId, prescriptionRepository);
    await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 3 }, doctorId, prescriptionRepository);
    await createPrescriptionLine(visit.id, { medicineId: otherMedicine.id, quantityBase: 1 }, doctorId, prescriptionRepository);
    await addStock(otherMedicine.id, { lotNumber: "OTHER-EARLY", expiry: isoDate(2), firstReceived: isoDate(-20), quantity: 1, locationCode: "LOC-OTHER" });
    const first = await addStock(medicine.id, { lotNumber: "LOT-B", expiry: isoDate(10), firstReceived: isoDate(-11), quantity: 3, locationCode: "LOC-B" });
    const second = await addStock(medicine.id, { lotNumber: "LOT-A", expiry: isoDate(10), firstReceived: isoDate(-12), quantity: 3, locationCode: "LOC-A" });
    const preview = await previewPrescription(visit.id, previewRepository);
    expect(preview).toMatchObject({ fullyAvailable: true, totalRequestedBase: 7, totalAllocatedBase: 7, shortageBase: 0 });
    expect(preview.lines[0]?.allocations).toMatchObject([{ stockId: second.id, quantityBase: 3 }]);
    expect(preview.lines[1]?.allocations).toMatchObject([{ stockId: first.id, quantityBase: 3 }]);
    expect(preview.lines[2]?.medicineId).toBe(otherMedicine.id);
    expect(preview.lines[2]?.allocations).toMatchObject([{ stockId: expect.any(String), quantityBase: 1 }]);
    expect(preview.lines[2]?.allocations[0]?.stockId).not.toBe(first.id);
    expect(preview.lines[2]?.allocations[0]?.stockId).not.toBe(second.id);
    const allocatedStockIds = preview.lines.flatMap((line) => line.allocations.map((allocation) => allocation.stockId));
    expect(new Set(allocatedStockIds).size).toBe(allocatedStockIds.length);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ qtyOnHand: 3 });
    const repeated = await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) });
    expect(repeated.status).toBe(200);
    const firstRoutePayload = await (await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) })).json();
    const repeatedRoutePayload = await (await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) })).json();
    expect(firstRoutePayload).toMatchObject({ preview: { prescriptionId: visit.prescription.id, visitId: visit.id, clinicDate: expect.any(String), totalRequestedBase: 7, totalAllocatedBase: 7, fullyAvailable: true, lines: expect.any(Array) } });
    expect(repeatedRoutePayload).toEqual(firstRoutePayload);
  });

  it("áp dụng đủ các khóa tie-break FEFO theo thứ tự deterministic", async () => {
    const { visit, medicine } = await seedVisitAndMedicine();
    await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 8 }, doctorId, prescriptionRepository);
    const candidate = (id: string, overrides: Partial<FefoStockCandidate["lot"]> & { locationCode?: string } = {}): FefoStockCandidate => ({
      id,
      medicineId: medicine.id,
      lotId: `${id}-lot`,
      locationId: `${id}-location`,
      qtyOnHand: 1,
      lot: { id: `${id}-lot`, lotNumber: "LOT-SAME", expiryDate: new Date(`${isoDate(14)}T00:00:00.000Z`), firstReceivedDate: new Date(`${isoDate(-20)}T00:00:00.000Z`), ...overrides },
      medicine: { id: medicine.id, name: medicine.name, active: true },
      location: { id: `${id}-location`, code: overrides.locationCode ?? "LOC-SAME", active: true },
    });
    const candidates = [
      candidate("stock-id-b"),
      candidate("stock-location-b", { locationCode: "LOC-B" }),
      candidate("stock-lot-b", { lotNumber: "LOT-B" }),
      candidate("stock-received", { firstReceivedDate: new Date(`${isoDate(-50)}T00:00:00.000Z`) }),
      candidate("stock-expiry", { expiryDate: new Date(`${isoDate(10)}T00:00:00.000Z`) }),
      candidate("stock-id-a"),
      candidate("stock-location-a", { locationCode: "LOC-A" }),
      candidate("stock-lot-a", { lotNumber: "LOT-A" }),
    ];
    const repository: FefoPreviewRepository = {
      findPrescriptionForPreview: (visitId) => previewRepository.findPrescriptionForPreview(visitId),
      listStockCandidates: async () => candidates,
    };
    const preview = await previewPrescription(visit.id, repository);
    expect(preview.lines[0]?.allocations.map((allocation) => allocation.stockId)).toEqual([
      "stock-expiry",
      "stock-received",
      "stock-lot-a",
      "stock-lot-b",
      "stock-location-a",
      "stock-location-b",
      "stock-id-a",
      "stock-id-b",
    ]);
  });

  it("loại candidate không hợp lệ và trả shortage 200", async () => {
    const { visit, medicine } = await seedVisitAndMedicine();
    await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 5 }, doctorId, prescriptionRepository);
    await addStock(medicine.id, { lotNumber: "EXPIRED", expiry: TODAY, firstReceived: isoDate(-20), quantity: 10, locationCode: "LOC-EXPIRED" });
    await addStock(medicine.id, { lotNumber: "MISSING", expiry: null, firstReceived: isoDate(-19), quantity: 10, locationCode: "LOC-MISSING" });
    await addStock(medicine.id, { lotNumber: "ZERO", expiry: isoDate(10), firstReceived: isoDate(-18), quantity: 0, locationCode: "LOC-ZERO" });
    const inactive = await addStock(medicine.id, { lotNumber: "INACTIVE-LOCATION", expiry: isoDate(10), firstReceived: isoDate(-17), quantity: 10, locationCode: "LOC-INACTIVE", locationActive: false });
    const preview = await previewPrescription(visit.id, previewRepository);
    expect(preview).toMatchObject({ fullyAvailable: false, totalRequestedBase: 5, totalAllocatedBase: 0, shortageBase: 5 });
    expect(preview.lines[0]?.excluded.map((candidate) => candidate.reasonCode)).toEqual(expect.arrayContaining(["EXPIRED", "MISSING_EXPIRY", "ZERO_STOCK", "INACTIVE_LOCATION"]));
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.findUniqueOrThrow({ where: { id: inactive.id } })).toMatchObject({ qtyOnHand: 10 });
  });

  it("từ chối preview khi visit/toa không ở DRAFT hoặc không đăng nhập", async () => {
    const { visit, medicine } = await seedVisitAndMedicine();
    await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 1 }, doctorId, prescriptionRepository);
    await prisma.visit.update({ where: { id: visit.id }, data: { status: "CONFIRMED" } });
    expect((await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) })).status).toBe(409);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) })).status).toBe(401);
    expect(await prisma.prescriptionLine.count()).toBe(1);
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("từ chối preview toa nháp chưa có dòng thuốc", async () => {
    const { visit } = await seedVisitAndMedicine();
    const response = await previewRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: visit.id }) });
    expect(response.status).toBe(409);
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });
});
