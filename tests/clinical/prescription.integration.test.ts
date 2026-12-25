import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPrescriptionRoute, POST as createLineRoute } from "@/app/api/clinical/visits/[id]/prescription/route";
import { PUT as updateLineRoute, DELETE as deleteLineRoute } from "@/app/api/clinical/visits/[id]/prescription/lines/[lineId]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createVisit } from "@/server/clinical/application/visit-service";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const patientRepository = new PrismaPatientRepository(prisma);
const visitRepository = new PrismaVisitRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});

afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

async function seedVisit() {
  const patient = await createPatient({ fullName: "Nguyễn Toa Thuốc", gender: "Nữ", birthDate: "1990-01-01", birthYear: null, phoneRaw: "0900000099", address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: "patient-prescription" });
  return createVisit({ patientId: patient.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-prescription", today: "2026-09-21" });
}

describe("Prescription lines", () => {
  it("tạo, sửa, xóa dòng toa nháp, snapshot giá/quy cách và tính lại tổng", async () => {
    const visit = await seedVisit();
    const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE", price: 1200, conversionUnit: 1 } });
    const alternateMedicine = await prisma.medicine.create({ data: { name: "Paracetamol hộp", unitBase: "BOX", price: 2500, conversionUnit: 12 } });
    // Đơn giá client gửi lên bị bỏ qua (D52): luôn lấy giá danh mục lúc kê.
    const created = await createLineRoute(new Request("http://localhost" + `/api/clinical/visits/${visit.id}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 3, unitPrice: 0 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { item: { totalAmount: number; lines: Array<Record<string, unknown>> } };
    expect(createdBody.item).toMatchObject({ totalAmount: 3600, lines: [{ medicineId: medicine.id, quantityBase: 3, unitBaseSnapshot: "Cái", conversionUnitSnapshot: 1, unitPriceSnapshot: 1200, lineAmount: 3600 }] });
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 3600 }, totalAmount: 0 });
    const lineId = String(createdBody.item.lines[0]?.id);
    const updated = await updateLineRoute(new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 5 }) }), { params: Promise.resolve({ id: visit.id, lineId }) });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ item: { totalAmount: 6000, lines: [{ quantityBase: 5, medicineId: medicine.id, unitBaseSnapshot: "Cái", conversionUnitSnapshot: 1, unitPriceSnapshot: 1200, lineAmount: 6000 }] } });
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 6000 }, totalAmount: 0 });
    // Đổi giá danh mục sau khi kê: sửa số lượng (không gửi đơn giá) vẫn giữ giá lúc kê.
    await prisma.medicine.update({ where: { id: medicine.id }, data: { price: 1500 } });
    const repriced = await updateLineRoute(new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 4, unitPrice: 1 }) }), { params: Promise.resolve({ id: visit.id, lineId }) });
    expect(repriced.status).toBe(200);
    expect(await repriced.json()).toMatchObject({ item: { totalAmount: 4800, lines: [{ quantityBase: 4, unitPriceSnapshot: 1200, lineAmount: 4800 }] } });
    await prisma.medicine.update({ where: { id: medicine.id }, data: { price: 1200 } });
    const changedMedicine = await updateLineRoute(new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: alternateMedicine.id, quantityBase: 2 }) }), { params: Promise.resolve({ id: visit.id, lineId }) });
    expect(changedMedicine.status).toBe(200);
    expect(await changedMedicine.json()).toMatchObject({ item: { totalAmount: 5000, lines: [{ quantityBase: 2, medicineId: alternateMedicine.id, unitBaseSnapshot: "Hộp", conversionUnitSnapshot: 12, unitPriceSnapshot: 2500, lineAmount: 5000 }] } });
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 5000 }, totalAmount: 0 });
    const secondLine = await createLineRoute(new Request("http://localhost" + `/api/clinical/visits/${visit.id}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 3 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(secondLine.status).toBe(201);
    const secondLineBody = await secondLine.json() as { item: { totalAmount: number; lines: Array<Record<string, unknown>> } };
    expect(secondLineBody.item.totalAmount).toBe(8600);
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 8600 }, totalAmount: 0 });
    const deleted = await deleteLineRoute(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: visit.id, lineId }) });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({ item: { totalAmount: 3600, lines: [{ medicineId: medicine.id, quantityBase: 3, lineAmount: 3600 }] } });
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 3600 }, totalAmount: 0 });
    const remainingLineId = String(secondLineBody.item.lines.find((line) => line.medicineId === medicine.id)?.id);
    const deletedRemaining = await deleteLineRoute(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: visit.id, lineId: remainingLineId }) });
    expect(deletedRemaining.status).toBe(200);
    expect(await deletedRemaining.json()).toMatchObject({ item: { totalAmount: 0, lines: [] } });
    expect(await visitRepository.findById(visit.id)).toMatchObject({ prescription: { totalAmount: 0 }, totalAmount: 0 });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("từ chối thuốc inactive, quantity sai và toa không còn DRAFT", async () => {
    const visit = await seedVisit();
    const medicine = await prisma.medicine.create({ data: { name: "Thuốc ngừng", unitBase: "PIECE", active: false } });
    const inactive = await createLineRoute(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(inactive.status).toBe(409);
    const invalid = await createLineRoute(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 0 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(invalid.status).toBe(400);
    await prisma.visit.update({ where: { id: visit.id }, data: { status: "CONFIRMED" } });
    const locked = await getPrescriptionRoute(new Request("http://localhost"), { params: Promise.resolve({ id: visit.id }) });
    expect(locked.status).toBe(200);
    const mutation = await createLineRoute(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(mutation.status).toBe(409);
    expect(await prisma.prescriptionLine.count()).toBe(0);
  });

  it("lưu và sửa ghi chú theo từng dòng toa, mặc định rỗng khi không truyền", async () => {
    const visit = await seedVisit();
    const medicine = await prisma.medicine.create({ data: { name: "Amoxicillin", unitBase: "PIECE", price: 1500, conversionUnit: 1 } });
    const withoutNotes = await createLineRoute(new Request("http://localhost" + `/api/clinical/visits/${visit.id}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 2 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(withoutNotes.status).toBe(201);
    const withoutNotesBody = await withoutNotes.json() as { item: { lines: Array<{ id: string; notes: string }> } };
    expect(withoutNotesBody.item.lines[0]).toMatchObject({ notes: "" });

    const withNotes = await createLineRoute(new Request("http://localhost" + `/api/clinical/visits/${visit.id}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1, notes: "  Uống sau ăn, chia 2 lần/ngày  " }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(withNotes.status).toBe(201);
    const withNotesBody = await withNotes.json() as { item: { lines: Array<{ id: string; notes: string }> } };
    const newLine = withNotesBody.item.lines.find((line) => line.notes !== "");
    expect(newLine).toMatchObject({ notes: "Uống sau ăn, chia 2 lần/ngày" });

    const lineId = String(newLine?.id);
    const updated = await updateLineRoute(new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1, notes: "Đổi liều: 1 viên/lần" }) }), { params: Promise.resolve({ id: visit.id, lineId }) });
    expect(updated.status).toBe(200);
    const updatedBody = await updated.json() as { item: { lines: Array<{ id: string; notes: string }> } };
    expect(updatedBody.item.lines.find((line) => line.id === lineId)).toMatchObject({ notes: "Đổi liều: 1 viên/lần" });
  });

  it("từ chối dòng toa khi tổng tiền vượt giới hạn Int32", async () => {
    const visit = await seedVisit();
    const expensiveMedicine = await prisma.medicine.create({ data: { name: "Thuốc đắt tiền", unitBase: "PIECE", price: 2000000000, conversionUnit: 1 } });
    const overflow = await createLineRoute(new Request("http://localhost" + `/api/clinical/visits/${visit.id}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: expensiveMedicine.id, quantityBase: 2 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(overflow.status).toBe(400);
    expect(await prisma.prescriptionLine.count()).toBe(0);
    expect(await prisma.prescription.findUnique({ where: { visitId: visit.id } })).toMatchObject({ totalAmount: 0 });
  });

  it("giữ session/error contract", async () => {
    const visit = await seedVisit();
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getPrescriptionRoute(new Request("http://localhost"), { params: Promise.resolve({ id: visit.id }) })).status).toBe(401);
    expect((await getPrescriptionRoute(new Request("http://localhost"), { params: Promise.resolve({ id: "not-a-uuid" }) })).status).toBe(400);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await updateLineRoute(new Request("http://localhost", { method: "PUT" }), { params: Promise.resolve({ id: visit.id, lineId: "not-a-uuid" }) })).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await deleteLineRoute(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: visit.id, lineId: "not-a-uuid" }) })).status).toBe(401);
  });
});
