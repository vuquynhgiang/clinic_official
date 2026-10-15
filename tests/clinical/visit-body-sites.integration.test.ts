import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as bodySitesRoute } from "@/app/api/clinical/patients/[id]/body-sites/route";
import { GET as getVisitRoute, PUT as updateVisitRoute } from "@/app/api/clinical/visits/[id]/route";
import { GET as listVisitsRoute } from "@/app/api/clinical/visits/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { clinicToday } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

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

async function patient(name = "Nguyễn Văn Khớp", phone = "0900000101") {
  return createPatient({ fullName: name, gender: "Nam", birthDate: "1970-01-01", birthYear: null, phoneRaw: phone, address: null, notes: null }, doctorId, patientRepository, { idempotencyKey: `patient-${phone}` });
}

async function visit(patientId: string, date: string, bodySites: unknown, key: string, diagnosis = "") {
  return createVisit({ patientId, visitDate: date, diagnosis, bodySites }, doctorId, visitRepository, { idempotencyKey: key, today: date });
}

/** Lịch sử chỉ tính phiếu đã hoàn thành (CONFIRMED); helper này tạo phiếu rồi chốt trực tiếp trong DB. */
async function completedVisit(patientId: string, date: string, bodySites: unknown, key: string, diagnosis = "") {
  const created = await visit(patientId, date, bodySites, key, diagnosis);
  await prisma.visit.update({ where: { id: created.id }, data: { status: "CONFIRMED" } });
  return created;
}

function put(visitId: string, body: unknown) {
  return updateVisitRoute(new Request(`http://localhost/api/clinical/visits/${visitId}`, { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ id: visitId }) });
}

const getVisit = (visitId: string) => getVisitRoute(new Request("http://localhost/x"), { params: Promise.resolve({ id: visitId }) });

describe("Vị trí cơ thể trên lượt khám", () => {
  it("lưu khi tạo, trả về ở chi tiết và danh sách theo thứ tự danh mục", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [{ regionCode: "LUMBAR_SPINE" }, { regionCode: "KNEE", side: "RIGHT" }, { regionCode: "KNEE", side: "LEFT" }], "bs-create-1");
    expect(created.bodySites).toEqual([{ regionCode: "KNEE", side: "LEFT" }, { regionCode: "KNEE", side: "RIGHT" }, { regionCode: "LUMBAR_SPINE", side: "NONE" }]);
    expect((await (await getVisit(created.id)).json()).item.bodySites).toHaveLength(3);
    const list = await (await listVisitsRoute(new Request(`http://localhost/api/clinical/visits?patientId=${p.id}`))).json();
    expect(list.items[0].bodySites).toEqual(created.bodySites);
  });

  it("lượt khám không có vị trí vẫn hoạt động và trả mảng rỗng", async () => {
    const p = await patient();
    const created = await createVisit({ patientId: p.id, visitDate: "2026-10-12" }, doctorId, visitRepository, { idempotencyKey: "bs-none", today: "2026-10-12" });
    expect(created.bodySites).toEqual([]);
  });

  it("sửa: vắng mặt giữ nguyên, mảng thay toàn bộ, mảng rỗng xóa hết", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-update-1");
    const base = { patientId: p.id, visitDate: "2026-10-12" };

    const kept = await (await put(created.id, { ...base, diagnosis: "Thoái hóa gối" })).json();
    expect(kept.item.bodySites).toEqual([{ regionCode: "KNEE", side: "LEFT" }]);

    const replaced = await (await put(created.id, { ...base, bodySites: [{ regionCode: "SHOULDER", side: "RIGHT" }, { regionCode: "ABD_EPIGASTRIC" }] })).json();
    expect(replaced.item.bodySites).toEqual([{ regionCode: "SHOULDER", side: "RIGHT" }, { regionCode: "ABD_EPIGASTRIC", side: "NONE" }]);
    await expect(prisma.visitBodySite.count({ where: { visitId: created.id } })).resolves.toBe(2);

    const cleared = await (await put(created.id, { ...base, bodySites: [] })).json();
    expect(cleared.item.bodySites).toEqual([]);
    await expect(prisma.visitBodySite.count({ where: { visitId: created.id } })).resolves.toBe(0);
  });

  it("từ chối vị trí không hợp lệ và không làm đổi dữ liệu cũ", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-invalid-1");
    const base = { patientId: p.id, visitDate: "2026-10-12" };
    for (const bodySites of [[{ regionCode: "KNEE" }], [{ regionCode: "NOPE", side: "NONE" }], [{ regionCode: "LUMBAR_SPINE", side: "LEFT" }]]) {
      const response = await put(created.id, { ...base, bodySites });
      expect(response.status).toBe(400);
    }
    expect((await (await getVisit(created.id)).json()).item.bodySites).toEqual([{ regionCode: "KNEE", side: "LEFT" }]);
  });

  it("chỉ lượt khám DRAFT mới được đổi vị trí", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-status-1");
    await prisma.visit.update({ where: { id: created.id }, data: { status: "CONFIRMED" } });
    const response = await put(created.id, { patientId: p.id, visitDate: "2026-10-12", bodySites: [] });
    expect(response.status).toBe(409);
    await expect(prisma.visitBodySite.count({ where: { visitId: created.id } })).resolves.toBe(1);
  });

  it("idempotency tạo phiếu: cùng khóa cùng vị trí trả lại phiếu cũ, khác vị trí là xung đột", async () => {
    const p = await patient();
    const first = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-idem-1");
    const replay = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-idem-1");
    expect(replay.id).toBe(first.id);
    await expect(visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "RIGHT" }], "bs-idem-1")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("audit ghi tên trường bodySites, không chứa nội dung lâm sàng", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [], "bs-audit-1");
    await put(created.id, { patientId: p.id, visitDate: "2026-10-12", bodySites: [{ regionCode: "HIP", side: "LEFT" }] });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "VISIT_UPDATED", objectId: created.id } });
    expect(audit.metadata).toMatchObject({ fields: expect.arrayContaining(["bodySites"]) });
    expect(JSON.stringify(audit.metadata)).not.toContain("HIP");
  });

  it("xóa lượt khám (cascade) thì xóa luôn vị trí", async () => {
    const p = await patient();
    const created = await visit(p.id, "2026-10-12", [{ regionCode: "KNEE", side: "LEFT" }], "bs-cascade-1");
    // Ứng dụng không xóa lượt khám; dọn các bản ghi tham chiếu (Restrict) để kiểm tra cascade của vị trí.
    await prisma.visitCreateRequest.deleteMany({ where: { visitId: created.id } });
    await prisma.prescription.deleteMany({ where: { visitId: created.id } });
    await prisma.visit.delete({ where: { id: created.id } });
    await expect(prisma.visitBodySite.count()).resolves.toBe(0);
  });
});

describe("Lịch sử theo vị trí của bệnh nhân", () => {
  const history = (patientId: string) => bodySitesRoute(new Request("http://localhost/x"), { params: Promise.resolve({ id: patientId }) });

  it("chỉ tính phiếu đã hoàn thành: gom theo vị trí và bên, bỏ nháp và đã hủy, không lẫn bệnh nhân khác", async () => {
    const p = await patient();
    const other = await patient("Trần Thị Khác", "0900000102");
    await completedVisit(p.id, "2026-07-01", [{ regionCode: "KNEE", side: "RIGHT" }], "h-1", "Đau gối phải lần 1");
    await completedVisit(p.id, "2026-08-15", [{ regionCode: "KNEE", side: "RIGHT" }, { regionCode: "LUMBAR_SPINE" }], "h-2", "Tiêm gối phải");
    const cancelled = await visit(p.id, "2026-09-01", [{ regionCode: "KNEE", side: "RIGHT" }], "h-3");
    await prisma.visit.update({ where: { id: cancelled.id }, data: { status: "CANCELLED" } });
    await visit(p.id, "2026-09-05", [{ regionCode: "KNEE", side: "RIGHT" }, { regionCode: "HIP", side: "LEFT" }], "h-6", "Phiếu nháp chưa hoàn thành");
    await completedVisit(p.id, "2026-09-10", [{ regionCode: "KNEE", side: "LEFT" }], "h-4");
    await completedVisit(other.id, "2026-09-20", [{ regionCode: "KNEE", side: "RIGHT" }], "h-5");

    const response = await history(p.id);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.clinicDate).toBe(clinicToday());
    expect(body.items.map((item: { regionCode: string; side: string; count: number }) => [item.regionCode, item.side, item.count])).toEqual([
      ["KNEE", "LEFT", 1],
      ["KNEE", "RIGHT", 2],
      ["LUMBAR_SPINE", "NONE", 1],
    ]);
    const right = body.items.find((item: { regionCode: string; side: string }) => item.regionCode === "KNEE" && item.side === "RIGHT");
    expect(right).toMatchObject({ label: "Gối phải", lastVisitDate: "2026-08-15" });
    expect(right.visits.map((v: { visitDate: string }) => v.visitDate)).toEqual(["2026-08-15", "2026-07-01"]);
    expect(right.visits[0].diagnosis).toBe("Tiêm gối phải");
    const expectedDays = Math.round((Date.parse(`${clinicToday()}T00:00:00Z`) - Date.parse("2026-08-15T00:00:00Z")) / 86_400_000);
    expect(right.daysSinceLast).toBe(expectedDays);
  });

  it("excludeVisitId bỏ lượt khám đang sửa khỏi lịch sử", async () => {
    const p = await patient();
    await completedVisit(p.id, "2026-07-01", [{ regionCode: "KNEE", side: "RIGHT" }], "ex-1");
    const current = await completedVisit(p.id, "2026-09-01", [{ regionCode: "KNEE", side: "RIGHT" }, { regionCode: "HIP", side: "LEFT" }], "ex-2");
    const response = await bodySitesRoute(new Request(`http://localhost/x?excludeVisitId=${current.id}`), { params: Promise.resolve({ id: p.id }) });
    const body = await response.json();
    expect(body.items.map((item: { regionCode: string; count: number }) => [item.regionCode, item.count])).toEqual([["KNEE", 1]]);
    const invalid = await bodySitesRoute(new Request("http://localhost/x?excludeVisitId=khong-hop-le"), { params: Promise.resolve({ id: p.id }) });
    expect(invalid.status).toBe(400);
  });

  it("bệnh nhân chưa có vị trí nào trả danh sách rỗng", async () => {
    const p = await patient();
    expect((await (await history(p.id)).json()).items).toEqual([]);
  });

  it("404 khi không có bệnh nhân, 400 khi mã sai, 401 khi chưa đăng nhập", async () => {
    expect((await history("22222222-2222-4222-8222-222222222222")).status).toBe(404);
    expect((await history("khong-phai-uuid")).status).toBe(400);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await history("22222222-2222-4222-8222-222222222222")).status).toBe(401);
  });
});
