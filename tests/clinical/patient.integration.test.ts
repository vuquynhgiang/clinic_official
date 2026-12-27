import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listPatientsRoute, POST as createPatientRoute } from "@/app/api/clinical/patients/route";
import { GET as getPatientRoute, PATCH as updatePatientRoute } from "@/app/api/clinical/patients/[id]/route";
import { POST as patientStatusRoute } from "@/app/api/clinical/patients/[id]/status/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { createPatient, listPatients, updatePatient } from "@/server/clinical/application/patient-service";
import { parsePatientInput, normalizePhone } from "@/server/clinical/domain/patient-command";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const repository = new PrismaPatientRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});

afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const valid = { fullName: "Nguyễn Thị An", gender: "Nữ" as const, birthYear: 1990, birthDate: null, phoneRaw: "+84 912 345 678", address: "12 Nguyễn Trãi", notes: "Tái khám theo hẹn" };

describe("Patient clinical slice", () => {
  it("chuẩn hóa phone rõ ràng và giữ nguyên phone nguồn", () => {
    expect(normalizePhone(" +84 912 345 678 ")).toBe("0912345678");
    expect(normalizePhone("0912 345 678")).toBe("0912345678");
    expect(normalizePhone("12-ab")).toBe("12ab");
    expect(parsePatientInput({ ...valid, phoneRaw: " 0912 345 678 " }).phoneRaw).toBe(" 0912 345 678 ");
    expect(() => parsePatientInput({ ...valid, birthYear: 0, birthDate: null })).toThrow("Năm sinh không hợp lệ.");
  });

  it("tạo hồ sơ với mã backend theo ngày và audit không chứa PHI", async () => {
    const patient = await createPatient(valid, doctorId, repository, { idempotencyKey: "patient-create-1" });
    expect(patient).toMatchObject({ patientCode: expect.stringMatching(/^BN\d{6}-001$/), fullName: valid.fullName, phoneRaw: valid.phoneRaw });
    const stored = await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } });
    expect(stored.phoneNormalized).toBe("0912345678");
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "PATIENT_CREATED", objectId: patient.id } });
    expect(audit).toMatchObject({ actorId: doctorId, metadata: { patientCode: patient.patientCode } });
    expect(JSON.stringify(audit.metadata)).not.toContain(valid.fullName);
    expect(JSON.stringify(audit.metadata)).not.toContain(valid.phoneRaw);
  });

  it("tìm theo mã/tên/phone, có pagination và không trả hồ sơ inactive", async () => {
    await createPatient(valid, doctorId, repository, { idempotencyKey: "patient-search-1" });
    await createPatient({ ...valid, fullName: "Trần Văn Bình", phoneRaw: "0900000000", birthYear: 1985 }, doctorId, repository, { idempotencyKey: "patient-search-2" });
    const byPhone = await listPatients({ search: "+84 912 345 678", page: 1, pageSize: 1 }, repository);
    expect(byPhone).toMatchObject({ total: 1, totalPages: 1, items: [{ phoneRaw: valid.phoneRaw }] });
    await expect(listPatients({ search: "+84 912", page: 1, pageSize: 10 }, repository)).resolves.toMatchObject({ total: 1 });
    const byName = await listPatients({ search: "Bình", page: 1, pageSize: 10 }, repository);
    expect(byName.items[0]?.fullName).toBe("Trần Văn Bình");
    const byCode = await listPatients({ search: byName.items[0]?.patientCode ?? "", page: 1, pageSize: 10 }, repository);
    expect(byCode.total).toBe(1);
    await prisma.patient.update({ where: { patientCode: byCode.items[0]?.patientCode }, data: { active: false } });
    await expect(listPatients({ search: "Bình", page: 1, pageSize: 10 }, repository)).resolves.toMatchObject({ total: 0, items: [] });
  });

  it("trả candidates và chỉ tạo khi người dùng xác nhận rõ ràng", async () => {
    const first = await createPatient(valid, doctorId, repository, { idempotencyKey: "patient-duplicate-1" });
    await expect(createPatient({ ...valid, fullName: "Nguyễn Thị An" }, doctorId, repository, { idempotencyKey: "patient-duplicate-2" })).rejects.toMatchObject({ code: "DUPLICATE_CANDIDATES", candidates: [expect.objectContaining({ id: first.id })] });
    await expect(prisma.patient.count()).resolves.toBe(1);
    const second = await createPatient({ ...valid, fullName: "Nguyễn Thị An" }, doctorId, repository, { idempotencyKey: "patient-duplicate-2", confirmDuplicate: true });
    expect(second.id).not.toBe(first.id);
    await expect(prisma.patient.count()).resolves.toBe(2);
  });

  it("hồ sơ đã xác nhận tạo dù gần trùng vẫn sửa được; đổi thông tin nhận diện mà trùng thì CONFLICT, xác nhận thì lưu", async () => {
    const first = await createPatient(valid, doctorId, repository, { idempotencyKey: "twin-1" });
    const second = await createPatient({ ...valid, fullName: "Nguyễn Thị An Nhiên" }, doctorId, repository, { idempotencyKey: "twin-2", confirmDuplicate: true });
    await expect(updatePatient(second.id, { ...valid, fullName: "Nguyễn Thị An Nhiên", address: "Địa chỉ mới" }, doctorId, repository)).resolves.toMatchObject({ address: "Địa chỉ mới" });
    await expect(updatePatient(first.id, { ...valid, notes: "Ghi chú mới" }, doctorId, repository)).resolves.toMatchObject({ notes: "Ghi chú mới" });
    const third = await createPatient({ ...valid, fullName: "Trần Văn Bình", phoneRaw: "0987000111" }, doctorId, repository, { idempotencyKey: "other" });
    await expect(updatePatient(third.id, { ...valid, fullName: "Trần Văn Bình", phoneRaw: "0912345678" }, doctorId, repository)).resolves.toMatchObject({ phoneRaw: "0912345678" });
    await expect(updatePatient(third.id, { ...valid, fullName: "Nguyễn Thị An", phoneRaw: "0912345678" }, doctorId, repository)).rejects.toMatchObject({ code: "CONFLICT" });
    const response = await updatePatientRoute(new Request(`http://localhost/api/clinical/patients/${third.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...valid, fullName: "Nguyễn Thị An", phoneRaw: "0912345678", confirmDuplicate: true }) }), { params: Promise.resolve({ id: third.id }) });
    expect(response.status).toBe(200);
  });

  it("D65: ngừng hồ sơ cần lý do, ẩn khỏi danh sách mặc định, chặn khi còn phiếu nháp hoặc lịch đã đặt; dùng lại thì hiện lại", async () => {
    const patient = await createPatient(valid, doctorId, repository, { idempotencyKey: "status-1" });
    const status = (body: unknown) => patientStatusRoute(new Request(`http://localhost/api/clinical/patients/${patient.id}/status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: patient.id }) });
    expect((await status({ active: false })).status).toBe(400);
    const draft = await prisma.visit.create({ data: { patientId: patient.id, createdBy: doctorId, visitDate: new Date() } });
    const blocked = await status({ active: false, reason: "Trùng hồ sơ" });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toContain("phiếu khám nháp");
    await prisma.visit.update({ where: { id: draft.id }, data: { status: "CANCELLED" } });
    const deactivated = await status({ active: false, reason: "Trùng hồ sơ BN-khác" });
    expect(deactivated.status).toBe(200);
    expect(await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } })).toMatchObject({ active: false, inactiveReason: "Trùng hồ sơ BN-khác", inactivatedBy: doctorId });
    await expect(listPatients({ page: 1, pageSize: 10 }, repository)).resolves.toMatchObject({ total: 0 });
    await expect(listPatients({ page: 1, pageSize: 10, state: "inactive" }, repository)).resolves.toMatchObject({ total: 1 });
    await expect(listPatients({ page: 1, pageSize: 10, state: "active,inactive" }, repository)).resolves.toMatchObject({ total: 1 });
    expect(await prisma.auditEvent.count({ where: { action: "PATIENT_DEACTIVATED", objectId: patient.id } })).toBe(1);
    expect((await status({ active: true })).status).toBe(200);
    expect(await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } })).toMatchObject({ active: true, inactiveReason: null, inactivatedAt: null });
    await expect(listPatients({ page: 1, pageSize: 10 }, repository)).resolves.toMatchObject({ total: 1 });
  });

  it("idempotency cùng payload trả record cũ, khác payload bị conflict", async () => {
    const first = await createPatient(valid, doctorId, repository, { idempotencyKey: "patient-idempotent" });
    await expect(createPatient(valid, doctorId, repository, { idempotencyKey: "patient-idempotent" })).resolves.toMatchObject({ id: first.id });
    await expect(createPatient({ ...valid, fullName: "Tên khác" }, doctorId, repository, { idempotencyKey: "patient-idempotent" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("validation birthDate XOR birthYear giữ dữ liệu và không ghi DB", async () => {
    expect(() => parsePatientInput({ ...valid, birthDate: "1990-01-01", birthYear: 1990 })).toThrow("Chỉ nhập ngày sinh hoặc năm sinh.");
    expect(() => parsePatientInput({ ...valid, birthDate: "2030-01-01", birthYear: null })).toThrow("Ngày sinh không được ở tương lai.");
    await expect(prisma.patient.count()).resolves.toBe(0);
  });

  it("edit giữ mã, cập nhật dữ liệu và audit field names không chứa PHI", async () => {
    const first = await createPatient(valid, doctorId, repository, { idempotencyKey: "patient-edit-1" });
    const updated = await updatePatient(first.id, { ...valid, fullName: "Nguyễn Thị An Cập Nhật", birthDate: "1990-01-02", birthYear: null, phoneRaw: "0912345678" }, doctorId, repository);
    expect(updated).toMatchObject({ id: first.id, patientCode: first.patientCode, fullName: "Nguyễn Thị An Cập Nhật", phoneRaw: "0912345678" });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "PATIENT_UPDATED", objectId: first.id } });
    expect(JSON.stringify(audit.metadata)).not.toContain("Nguyễn Thị An Cập Nhật");
    expect(JSON.stringify(audit.metadata)).not.toContain("0912345678");
  });

  it("API guard và HTTP contract cho search/create/update", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await listPatientsRoute(new Request("http://localhost/api/clinical/patients"))).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", body: "{}" }))).status).toBe(401);
    const malformedResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json" }, body: "null" }));
    expect(malformedResponse.status).toBe(400);
    const createResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "patient-api-1" }, body: JSON.stringify(valid) }));
    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as { item: { id: string; patientCode: string } };
    const listResponse = await listPatientsRoute(new Request("http://localhost/api/clinical/patients?search=0912"));
    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject({ total: 1, items: [{ id: created.item.id }] });
    const patchResponse = await updatePatientRoute(new Request(`http://localhost/api/clinical/patients/${created.item.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...valid, fullName: "Nguyễn Thị An API", birthYear: 1991 }) }), { params: Promise.resolve({ id: created.item.id }) });
    expect(patchResponse.status).toBe(200);
    expect(await patchResponse.json()).toMatchObject({ item: { patientCode: created.item.patientCode, fullName: "Nguyễn Thị An API" } });
    const detailResponse = await getPatientRoute(new Request("http://localhost/api/clinical/patients/detail"), { params: Promise.resolve({ id: created.item.id }) });
    expect(detailResponse.status).toBe(200);
  });

  it("API duplicate warning, confirmed create và conflicting update giữ nguyên dữ liệu", async () => {
    const firstResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "patient-api-duplicate-1" }, body: JSON.stringify(valid) }));
    expect(firstResponse.status).toBe(201);
    const first = (await firstResponse.json()) as { item: { id: string } };
    const duplicateResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "patient-api-duplicate-2" }, body: JSON.stringify(valid) }));
    expect(duplicateResponse.status).toBe(409);
    expect(await duplicateResponse.json()).toMatchObject({ error: { code: "DUPLICATE_CANDIDATES", candidates: [expect.objectContaining({ id: first.item.id })] } });
    const confirmedResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "patient-api-duplicate-2" }, body: JSON.stringify({ ...valid, confirmDuplicate: true }) }));
    expect(confirmedResponse.status).toBe(201);
    const confirmed = (await confirmedResponse.json()) as { item: { id: string } };
    expect(confirmed.item.id).not.toBe(first.item.id);

    const otherInput = { ...valid, fullName: "Trần Văn Bình", phoneRaw: "0900000000", birthYear: 1985 };
    const otherResponse = await createPatientRoute(new Request("http://localhost/api/clinical/patients", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "patient-api-conflict-2" }, body: JSON.stringify(otherInput) }));
    expect(otherResponse.status).toBe(201);
    const before = await prisma.patient.findUniqueOrThrow({ where: { id: first.item.id } });
    const conflictResponse = await updatePatientRoute(new Request(`http://localhost/api/clinical/patients/${first.item.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(otherInput) }), { params: Promise.resolve({ id: first.item.id }) });
    expect(conflictResponse.status).toBe(409);
    expect(await conflictResponse.json()).toMatchObject({ error: { code: "CONFLICT", candidates: [expect.anything()] } });
    await expect(prisma.patient.findUniqueOrThrow({ where: { id: first.item.id } })).resolves.toMatchObject({ fullName: before.fullName, phoneRaw: before.phoneRaw, patientCode: before.patientCode });
    expect((await updatePatientRoute(new Request("http://localhost/api/clinical/patients/not-a-uuid", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(otherInput) }), { params: Promise.resolve({ id: "not-a-uuid" }) })).status).toBe(400);
  });
});

describe("gợi ý hồ sơ gần giống và phát hiện trùng mở rộng", () => {
  it("gợi ý theo tên không dấu, kèm giới tính, tuổi, SĐT, xếp hồ sơ giống nhất lên đầu và kèm lần khám gần nhất", async () => {
    const { suggestPatients } = await import("@/server/clinical/application/patient-suggest");
    const a = await prisma.patient.create({ data: { patientCode: "SG-1", fullName: "Nguyễn Văn An", gender: "MALE", birthDate: new Date("1990-08-15T00:00:00Z"), phoneRaw: "0912345678", phoneNormalized: "0912345678" } });
    await prisma.patient.create({ data: { patientCode: "SG-2", fullName: "Nguyễn Văn Anh", gender: "MALE", phoneRaw: "0988888888", phoneNormalized: "0988888888" } });
    await prisma.patient.create({ data: { patientCode: "SG-3", fullName: "Trần Thị Bình", gender: "FEMALE" } });
    const items = await suggestPatients(prisma, { name: "nguyen van an", birthDate: "1990-08-15" });
    expect(items[0]).toMatchObject({ patientCode: "SG-1", phone: "0912345678", gender: "Nam", level: "strong" });
    expect(typeof items[0].ageYears).toBe("number");
    expect(items.map((item) => item.patientCode)).not.toContain("SG-3");
    expect(a.id).toBe(items[0].id);
    expect(await suggestPatients(prisma, { name: "x" })).toEqual([]);
    expect((await suggestPatients(prisma, { name: "", nationalId: "001090012345" }))).toEqual([]);
  });

  it("lưu hồ sơ mới cảnh báo trùng theo giấy tờ hoặc theo họ tên + ngày sinh dù chưa có số điện thoại", async () => {
    await prisma.patient.create({ data: { patientCode: "DP-1", fullName: "Lê Thị Hoa", gender: "FEMALE", birthDate: new Date("1985-03-02T00:00:00Z"), nationalId: "001085000111" } });
    const repo = new PrismaPatientRepository(prisma);
    const base = { fullName: "Lê Thị Hoa", gender: "Nữ" as const, birthDate: new Date("1985-03-02T00:00:00Z"), birthYear: null, phoneRaw: null, address: null, notes: null };
    expect((await repo.findDuplicateCandidates({ ...base } as never)).map((c) => c.patientCode)).toEqual(["DP-1"]);
    expect((await repo.findDuplicateCandidates({ ...base, fullName: "Tên khác hẳn", birthDate: null, nationalId: "001085000111" } as never)).map((c) => c.patientCode)).toEqual(["DP-1"]);
    expect(await repo.findDuplicateCandidates({ ...base, fullName: "Phạm Văn Cường" } as never)).toEqual([]);
  });
});
