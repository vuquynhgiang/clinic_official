import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listVisitsRoute, POST as createVisitRoute } from "@/app/api/clinical/visits/route";
import { GET as getVisitRoute, PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createVisit, listVisits } from "@/server/clinical/application/visit-service";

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

async function createTestPatient(fullName = "Nguyễn Thị An", phoneRaw = "0900000001") {
  return createPatient({ fullName, gender: "Nữ", birthDate: "1990-01-01", birthYear: null, phoneRaw, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `patient-${phoneRaw}` });
}

describe("Visit workspace clinical slice", () => {
  it("tạo Visit DRAFT và Prescription DRAFT atomic, có audit không chứa PHI", async () => {
    const patient = await createTestPatient();
    const visit = await createVisit({ patientId: patient.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-create-1", today: "2026-09-21" });
    expect(visit).toMatchObject({ patientId: patient.id, visitDate: new Date("2026-09-21T00:00:00.000Z"), status: "DRAFT", patient: { patientCode: patient.patientCode }, prescription: { status: "DRAFT", totalAmountVnd: 0 } });
    await expect(prisma.prescription.count({ where: { visitId: visit.id } })).resolves.toBe(1);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_CREATED", objectId: visit.id } });
    expect(JSON.stringify(audit.metadata)).not.toContain(patient.fullName);
    expect(JSON.stringify(audit.metadata)).not.toContain(patient.phoneRaw ?? "");
  });

  it("lưu nội dung khám, phí dịch vụ và tính tổng phiếu từ phí cộng tổng toa", async () => {
    const patient = await createTestPatient("Nguyễn Nội Dung", "0900000011");
    const visit = await createVisit({ patientId: patient.id, visitDate: "2026-09-21", reasonForVisit: "Đau bụng", symptoms: "Đau âm ỉ vùng thượng vị", examFindings: "Ấn đau nhẹ", diagnosis: "Viêm dạ dày", conclusion: "Theo dõi đáp ứng điều trị", recommendation: "Tái khám khi triệu chứng tăng", serviceFeeVnd: 12000 }, doctorId, visitRepository, { idempotencyKey: "visit-clinical-content", today: "2026-09-21" });
    expect(visit).toMatchObject({ reasonForVisit: "Đau bụng", symptoms: "Đau âm ỉ vùng thượng vị", examFindings: "Ấn đau nhẹ", diagnosis: "Viêm dạ dày", conclusion: "Theo dõi đáp ứng điều trị", recommendation: "Tái khám khi triệu chứng tăng", serviceFeeVnd: 12000, totalAmountVnd: 12000, prescription: { totalAmountVnd: 0 } });

    const updated = await visitRepository.update(visit.id, { patientId: patient.id, visitDate: "2026-09-21", reasonForVisit: "Đau bụng sau ăn", symptoms: "Đau tăng sau bữa tối", examFindings: "Ấn đau nhẹ vùng thượng vị", diagnosis: "Viêm dạ dày cấp", conclusion: "Tiếp tục theo dõi", recommendation: "Ăn mềm, tái khám sau 2 ngày", serviceFeeVnd: 15000 }, doctorId);
    expect(updated).toMatchObject({ reasonForVisit: "Đau bụng sau ăn", symptoms: "Đau tăng sau bữa tối", examFindings: "Ấn đau nhẹ vùng thượng vị", diagnosis: "Viêm dạ dày cấp", conclusion: "Tiếp tục theo dõi", recommendation: "Ăn mềm, tái khám sau 2 ngày", serviceFeeVnd: 15000, totalAmountVnd: 15000 });
    await prisma.prescription.update({ where: { id: visit.prescription.id }, data: { totalAmountVnd: 3000 } });
    const reopened = await getVisitRoute(new Request("http://localhost/api/clinical/visits/detail"), { params: Promise.resolve({ id: visit.id }) });
    expect(await reopened.json()).toMatchObject({ item: { symptoms: "Đau tăng sau bữa tối", examFindings: "Ấn đau nhẹ vùng thượng vị", recommendation: "Ăn mềm, tái khám sau 2 ngày", serviceFeeVnd: 15000, prescription: { totalAmountVnd: 3000 }, totalAmountVnd: 18000 } });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_UPDATED", objectId: visit.id } });
    expect(audit.metadata).toMatchObject({ fields: expect.arrayContaining(["reasonForVisit", "serviceFeeVnd"]) });
    expect(JSON.stringify(audit.metadata)).not.toContain("Đau bụng sau ăn");
    await expect(prisma.inventoryLedger.count()).resolves.toBe(0);
    await expect(prisma.stockByLocation.count()).resolves.toBe(0);
  });

  it("từ chối phí dịch vụ âm, không nguyên và không theo bước 1.000 VND", async () => {
    const patient = await createTestPatient("Nguyễn Kiểm Phí", "0900000012");
    await expect(createVisit({ patientId: patient.id, serviceFeeVnd: -1000 }, doctorId, visitRepository, { idempotencyKey: "visit-negative-fee", today: "2026-09-21" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(createVisit({ patientId: patient.id, serviceFeeVnd: 1001 }, doctorId, visitRepository, { idempotencyKey: "visit-step-fee", today: "2026-09-21" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(createVisit({ patientId: patient.id, serviceFeeVnd: false }, doctorId, visitRepository, { idempotencyKey: "visit-boolean-fee", today: "2026-09-21" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(prisma.visit.count()).resolves.toBe(0);
  });

  it("mặc định ngày khám theo clinic clock và từ chối patient không tồn tại", async () => {
    const patient = await createTestPatient("Trần Văn Bình", "0900000002");
    const visit = await createVisit({ patientId: patient.id }, doctorId, visitRepository, { idempotencyKey: "visit-default-date", today: "2026-09-21" });
    expect(visit.visitDate).toEqual(new Date("2026-09-21T00:00:00.000Z"));
    await expect(createVisit({ patientId: "00000000-0000-0000-0000-000000000000", visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-missing-patient", today: "2026-09-21" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(prisma.visit.count()).resolves.toBe(1);
  });

  it("từ chối ngày khám không tồn tại và không ghi database", async () => {
    const patient = await createTestPatient("Phạm Minh Hà", "0900000005");
    await expect(createVisit({ patientId: patient.id, visitDate: "2026-02-30" }, doctorId, visitRepository, { idempotencyKey: "visit-invalid-date", today: "2026-09-21" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(prisma.visit.count()).resolves.toBe(0);
  });

  it("idempotency cùng payload trả bản ghi cũ, payload khác bị conflict", async () => {
    const patient = await createTestPatient();
    const first = await createVisit({ patientId: patient.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-idempotent", today: "2026-09-21" });
    await expect(createVisit({ patientId: patient.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-idempotent", today: "2026-09-21" })).resolves.toMatchObject({ id: first.id });
    await expect(createVisit({ patientId: patient.id, visitDate: "2026-09-21", reasonForVisit: "Nội dung khác" }, doctorId, visitRepository, { idempotencyKey: "visit-idempotent", today: "2026-09-21" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createVisit({ patientId: patient.id, visitDate: "2026-09-22" }, doctorId, visitRepository, { idempotencyKey: "visit-idempotent", today: "2026-09-21" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(prisma.visit.count()).resolves.toBe(1);
  });

  it("retry đồng thời cùng idempotency key không tạo bản ghi trùng", async () => {
    const patient = await createTestPatient("Đỗ Minh Anh", "0900000006");
    const payload = { patientId: patient.id, visitDate: "2026-09-21" };
    const [first, second] = await Promise.all([
      createVisit(payload, doctorId, visitRepository, { idempotencyKey: "visit-concurrent", today: "2026-09-21" }),
      createVisit(payload, doctorId, visitRepository, { idempotencyKey: "visit-concurrent", today: "2026-09-21" }),
    ]);
    expect(first.id).toBe(second.id);
    await expect(prisma.visit.count()).resolves.toBe(1);
  });

  it("list history giữ đúng patient, prescription và pagination", async () => {
    const first = await createTestPatient("Nguyễn Thị An", "0900000003");
    const second = await createTestPatient("Lê Văn Cường", "0900000004");
    await createVisit({ patientId: first.id, visitDate: "2026-09-20" }, doctorId, visitRepository, { idempotencyKey: "visit-history-1", today: "2026-09-21" });
    await createVisit({ patientId: first.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-history-2", today: "2026-09-21" });
    await createVisit({ patientId: second.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-history-3", today: "2026-09-21" });
    const result = await listVisits({ search: "Nguyễn Thị An", page: 1, pageSize: 1 }, visitRepository);
    expect(result).toMatchObject({ total: 2, totalPages: 2, items: [{ patient: { id: first.id } }] });
    expect(result.items[0]?.prescription.id).toBeTruthy();
    expect(result.items[0]?.patient.id).not.toBe(second.id);
  });

  it("API guard, create, list và detail giữ HTTP contract", async () => {
    const patient = await createTestPatient();
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await listVisitsRoute(new Request("http://localhost/api/clinical/visits"))).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await createVisitRoute(new Request("http://localhost/api/clinical/visits", { method: "POST", body: "{}" }))).status).toBe(401);
    const response = await createVisitRoute(new Request("http://localhost/api/clinical/visits", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "visit-api-1" }, body: JSON.stringify({ patientId: patient.id, visitDate: "2026-09-21", reasonForVisit: "Đau đầu", diagnosis: "Theo dõi", serviceFeeVnd: 9000 }) }));
    expect(response.status).toBe(201);
    const created = (await response.json()) as { item: { id: string; visitDate: string; reasonForVisit: string; serviceFeeVnd: number; totalAmountVnd: number; prescription: { status: string } } };
    expect(created.item).toMatchObject({ visitDate: "2026-09-21", reasonForVisit: "Đau đầu", serviceFeeVnd: 9000, totalAmountVnd: 9000, prescription: { status: "DRAFT" } });
    const updateResponse = await updateVisitRoute(new Request("http://localhost/api/clinical/visits/detail", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId: patient.id, visitDate: "2026-09-22", symptoms: "Đau tăng về chiều", conclusion: "Theo dõi đáp ứng", serviceFeeVnd: 12000 }) }), { params: Promise.resolve({ id: created.item.id }) });
    expect(updateResponse.status).toBe(200);
    expect(await updateResponse.json()).toMatchObject({ item: { id: created.item.id, visitDate: "2026-09-22", symptoms: "Đau tăng về chiều", serviceFeeVnd: 12000, totalAmountVnd: 12000 } });
    const updateAudit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_UPDATED", objectId: created.item.id } });
    expect(updateAudit.metadata).toMatchObject({ fields: expect.arrayContaining(["patientId", "visitDate", "symptoms", "conclusion", "serviceFeeVnd"]) });
    const listResponse = await listVisitsRoute(new Request("http://localhost/api/clinical/visits?search=Nguyễn"));
    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject({ total: 1, totalPages: 1, items: [{ id: created.item.id, visitDate: "2026-09-22", patient: { id: patient.id } }] });
    const detail = await getVisitRoute(new Request("http://localhost/api/clinical/visits/detail"), { params: Promise.resolve({ id: created.item.id }) });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ item: { id: created.item.id, patient: { id: patient.id }, reasonForVisit: "Đau đầu", symptoms: "Đau tăng về chiều", conclusion: "Theo dõi đáp ứng", serviceFeeVnd: 12000, totalAmountVnd: 12000 } });
    expect((await getVisitRoute(new Request("http://localhost/api/clinical/visits/missing"), { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) })).status).toBe(404);
  });

  it("chỉnh sửa lượt khám chỉ cho draft và giữ error contract", async () => {
    const patient = await createTestPatient("Lê Minh Châu", "0900000007");
    const visit = await createVisit({ patientId: patient.id, visitDate: "2026-09-21" }, doctorId, visitRepository, { idempotencyKey: "visit-update-guard", today: "2026-09-21" });
    await prisma.visit.update({ where: { id: visit.id }, data: { status: "CONFIRMED" } });
    const confirmedResponse = await updateVisitRoute(new Request("http://localhost/api/clinical/visits/detail", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId: patient.id, visitDate: "2026-09-22" }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(confirmedResponse.status).toBe(409);
    await expect(prisma.visit.findUniqueOrThrow({ where: { id: visit.id }, select: { visitDate: true, serviceFeeVnd: true } })).resolves.toMatchObject({ visitDate: new Date("2026-09-21T00:00:00.000Z"), serviceFeeVnd: 0 });

    await prisma.visit.update({ where: { id: visit.id }, data: { status: "CANCELLED" } });
    const cancelledResponse = await updateVisitRoute(new Request("http://localhost/api/clinical/visits/detail", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId: patient.id, visitDate: "2026-09-22", serviceFeeVnd: 5000 }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(cancelledResponse.status).toBe(409);
    await expect(prisma.visit.findUniqueOrThrow({ where: { id: visit.id }, select: { serviceFeeVnd: true } })).resolves.toMatchObject({ serviceFeeVnd: 0 });

    const invalidResponse = await updateVisitRoute(new Request("http://localhost/api/clinical/visits/detail", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId: patient.id, visitDate: "not-a-date" }) }), { params: Promise.resolve({ id: visit.id }) });
    expect(invalidResponse.status).toBe(400);
    mockedDoctor.mockResolvedValueOnce(null);
    const unauthorizedResponse = await updateVisitRoute(new Request("http://localhost/api/clinical/visits/detail", { method: "PUT", body: "{}" }), { params: Promise.resolve({ id: visit.id }) });
    expect(unauthorizedResponse.status).toBe(401);
  });
});
