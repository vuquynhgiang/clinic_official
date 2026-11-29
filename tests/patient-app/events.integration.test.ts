import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { POST as reopenRoute } from "@/app/api/clinical/visits/[id]/reopen/route";
import { POST as cancelRoute } from "@/app/api/clinical/visits/[id]/cancel/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import type { PatientEvent } from "@/server/patient-app/event-builders";
import { PatientApiError, type PatientApiClient, type PatientLinkChange } from "@/server/patient-app/patient-api-client";
import { MAX_EVENT_ATTEMPTS, runPatientAppSync, setPatientAppEnabled } from "@/server/patient-app/sync-service";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
// Kho tệp giả trong bộ nhớ để thử ảnh thuốc thu nhỏ mà không ghi vào thư mục storage của dự án.
const files = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("@/server/storage", () => ({ getFileStorage: () => ({ get: async (key: string) => files.get(key) ?? null, put: async () => { throw new Error("không dùng"); }, delete: async () => undefined }) }));

const prisma = getPrismaClient();
const pharmacy = new PrismaPharmacyRepository(prisma);
const prescriptions = new PrismaPrescriptionRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let patientId = "";
let seq = 0;
let k = 0;
const iso = (offset: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const TODAY = iso(0);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (route: typeof completeRoute, id: string, body: unknown = {}) => route(new Request("http://localhost/x", { method: "POST", headers: { "idempotency-key": `k-${++k}`, "content-type": "application/json" }, body: JSON.stringify(body) }), params(id));

function fakeClient(opts: { links?: PatientLinkChange[]; failWith?: PatientApiError } = {}) {
  const sent: PatientEvent[][] = [];
  const client: PatientApiClient = {
    putIndex: async (_name, items) => ({ upserted: items.length, removed: 0 }),
    getLinks: async (cursor) => { const page = (opts.links ?? []).slice(cursor); return { items: page, nextCursor: cursor + page.length }; },
    postEvents: async (events) => { if (opts.failWith) throw opts.failWith; sent.push(events); return { accepted: events.length, stale: 0, unlinked: [] }; },
  };
  return { client, sent, events: () => sent.flat() };
}

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "BS Lan", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
  await prisma.tenantSettings.create({ data: { id: 1, businessName: "Phòng khám Thử", stages: {} } });
  const patient = await createPatient({ fullName: "Nguyễn Văn An", gender: "Nam", birthDate: "1990-01-01", birthYear: null, phoneRaw: "0901234567", address: null, notes: null }, doctorId, new PrismaPatientRepository(prisma), { idempotencyKey: "p-pa-1" });
  patientId = patient.id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const med = (name: string) => prisma.medicine.create({ data: { name, unitBase: "PIECE", price: 1000, conversionUnit: 1, prescribingUnit: "Viên", activeIngredient: "Paracetamol", strength: "500mg", administrationRoute: "Uống" } });
async function addStock(medicineId: string, qty: number) {
  const location = await prisma.location.create({ data: { code: `LOC-${++seq}`, warehouse: "Kho", storageType: "THUONG" } });
  const lot = await prisma.lot.create({ data: { medicineId, lotNumber: `LOT-${seq}`, expiredDate: new Date(`${iso(455)}T00:00:00.000Z`) /* > 90 ngày: không buộc kê mua ngoài (prescription-expiry) */, firstReceivedDate: new Date(`${iso(-30)}T00:00:00.000Z`) } });
  await prisma.stockByLocation.create({ data: { medicineId, lotId: lot.id, locationId: location.id, qtyOnHand: qty } });
}
/** Phiếu khám nháp có một dòng toa, đủ liều theo buổi; chưa hoàn thành. */
async function draftVisit() {
  const visit = await createVisit({ patientId, visitDate: TODAY, serviceFee: 50000 }, doctorId, new PrismaVisitRepository(prisma), { idempotencyKey: `v-${++seq}`, today: TODAY });
  await prisma.visit.update({ where: { id: visit.id }, data: { reasonForVisit: "LÝ DO NỘI BỘ", symptoms: "TRIỆU CHỨNG NỘI BỘ", examFindings: "KHÁM NỘI BỘ", diagnosis: "Viêm họng cấp", conclusion: "Nghỉ ngơi, uống nhiều nước", recommendation: "Tái khám nếu sốt" } });
  const medicine = await med("Paracetamol 500mg");
  const line = (await createPrescriptionLine(visit.id, { medicineId: medicine.id, quantityBase: 6 }, doctorId, prescriptions)).lines[0];
  await prisma.prescriptionLine.update({ where: { id: line.id }, data: { doseSchedule: [{ slot: "morning", dose: 1 }, { slot: "evening", dose: 2 }], mealRelation: "AFTER", days: 2, notes: "GHI CHÚ TOA" } });
  await addStock(medicine.id, 50);
  return { visit, line, medicine };
}
const link = (status: "LINKED" | "REVOKED" = "LINKED", id = randomUUID()) => prisma.patientAppLink.create({ data: { linkId: id, patientId, status, changedAt: new Date() } });
const outbox = () => prisma.patientAppOutbox.findMany({ orderBy: { id: "asc" } });

describe("hàng đợi app bệnh nhân: chỉ ghi khi cần", () => {
  it("kết nối tắt hoặc bệnh nhân chưa liên kết thì không ghi gì", async () => {
    const { visit } = await draftVisit();
    expect((await post(completeRoute, visit.id)).status).toBe(200);
    expect(await outbox()).toHaveLength(0);
    await setPatientAppEnabled(prisma, true); // bật nhưng chưa liên kết
    await post(reopenRoute, visit.id, { reason: "Sửa lại toa" });
    expect(await outbox()).toHaveLength(0);
    await link("REVOKED");
    await post(completeRoute, visit.id);
    expect(await outbox()).toHaveLength(0);
  });

  it("đã bật và liên kết: hoàn thành, mở lại, hủy phiếu khám mỗi lần một dòng; bán và hủy phiếu bán thuốc cũng vậy", async () => {
    const { visit, line } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    await post(reopenRoute, visit.id, { reason: "Sửa lại toa" });
    await post(completeRoute, visit.id);
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: line.id, quantity: 3 }], paymentMethod: "CASH" }, doctorId, "sale-1");
    await pharmacy.voidSale(sale.id, "Khách đổi ý", doctorId);
    const rows = await outbox();
    expect(rows.map((row) => [row.entityType, row.entityId])).toEqual([["VISIT", visit.id], ["VISIT", visit.id], ["VISIT", visit.id], ["SALE", sale.id], ["SALE", sale.id]]);
    expect(rows.every((row) => row.patientId === patientId)).toBe(true);
  });

  it("nghiệp vụ thất bại thì không để lại dòng nào (cùng transaction)", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await prisma.paraclinicalService.create({ data: { code: "XN", name: "Xét nghiệm", price: 1000 } });
    const service = await prisma.paraclinicalService.findFirstOrThrow();
    await prisma.paraclinicalOrder.create({ data: { visitId: visit.id, serviceId: service.id, serviceCode: "XN", serviceName: "Xét nghiệm", price: 1000, status: "ORDERED", orderedBy: doctorId, idempotencyKey: randomUUID() } });
    expect((await post(completeRoute, visit.id)).status).toBe(409); // còn chỉ định chưa có kết quả
    expect(await outbox()).toHaveLength(0);
  });
});

describe("gửi sự kiện", () => {
  it("phiếu khám hoàn thành gửi khám và toa: có kết luận, liều, cách dùng, hoạt chất; KHÔNG có lý do khám, triệu chứng, khám thực thể", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    const fake = fakeClient();
    expect(await runPatientAppSync(prisma, fake.client)).toMatchObject({ status: "OK", eventsSent: 2 });
    const [visitEvent, rxEvent] = fake.events();
    expect(visitEvent).toMatchObject({ type: "VISIT", externalId: visit.id, externalPatientId: patientId, status: "CONFIRMED", payload: { clinicName: "Phòng khám Thử", doctorName: "BS Lan", diagnosis: "Viêm họng cấp", conclusion: "Nghỉ ngơi, uống nhiều nước", recommendation: "Tái khám nếu sốt" } });
    expect(rxEvent).toMatchObject({ type: "PRESCRIPTION", status: "CONFIRMED", externalPatientId: patientId });
    // Mã phiếu khám chỉ duy nhất trong từng phòng khám: cả khám và toa mang visitId (duy nhất) để app ghép đúng.
    expect(visitEvent.payload.visitId).toBe(visit.id);
    expect(rxEvent.payload.visitId).toBe(visit.id);
    const line = (rxEvent.payload.lines as Array<Record<string, unknown>>)[0];
    expect(line).toMatchObject({ medicineName: "Paracetamol 500mg", activeIngredient: "Paracetamol", strength: "500mg", quantity: 6, unit: "Viên", days: 2, mealRelation: "AFTER", usage: "Uống sáng 1 viên, tối 2 viên, sau ăn, trong 2 ngày" });
    const everything = JSON.stringify(fake.events());
    for (const secret of ["LÝ DO NỘI BỘ", "TRIỆU CHỨNG NỘI BỘ", "KHÁM NỘI BỘ"]) expect(everything).not.toContain(secret);
    expect(await outbox()).toHaveLength(0);
  });

  it("dòng toa kèm các ảnh thuốc thu nhỏ (ảnh mặc định đứng đầu)", async () => {
    const { visit, medicine } = await draftVisit();
    const bytes = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    files.set("medicines/m1/default-thumb.jpg", bytes);
    files.set("medicines/m1/other-thumb.jpg", Buffer.from([9, 9, 9]));
    await prisma.medicineImage.create({ data: { medicineId: medicine.id, storageKey: "medicines/m1/other.jpg", thumbnailKey: "medicines/m1/other-thumb.jpg", contentType: "image/jpeg", size: 10, isDefault: false } });
    await prisma.medicineImage.create({ data: { medicineId: medicine.id, storageKey: "medicines/m1/default.jpg", thumbnailKey: "medicines/m1/default-thumb.jpg", contentType: "image/jpeg", size: 10, isDefault: true } });
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    const fake = fakeClient();
    await runPatientAppSync(prisma, fake.client);
    const rx = fake.events().find((event) => event.type === "PRESCRIPTION");
    // Ảnh mặc định đứng đầu, ảnh còn lại theo sau.
    expect((rx?.payload.lines as Array<Record<string, unknown>>)[0].imageThumbs).toEqual([`data:image/jpeg;base64,${bytes.toString("base64")}`, `data:image/jpeg;base64,${Buffer.from([9, 9, 9]).toString("base64")}`]);
    files.clear();
  });

  it("thuốc chưa có ảnh thì imageThumbs rỗng", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    const fake = fakeClient();
    await runPatientAppSync(prisma, fake.client);
    const rx = fake.events().find((event) => event.type === "PRESCRIPTION");
    expect((rx?.payload.lines as Array<Record<string, unknown>>)[0].imageThumbs).toEqual([]);
  });

  it("sự kiện khám kèm cận lâm sàng (tên và kết quả, không gồm chỉ định đã hủy hay ghi chú của bác sĩ) và chi phí đúng công thức phải thu", async () => {
    const { visit } = await draftVisit();
    const service = await prisma.paraclinicalService.create({ data: { code: "SA01", name: "Siêu âm khớp gối", price: 150000 } });
    const order = (name: string, price: number, extra: Record<string, unknown>) => prisma.paraclinicalOrder.create({ data: { visitId: visit.id, serviceId: service.id, serviceCode: "SA01", serviceName: name, price, orderedBy: doctorId, idempotencyKey: `cls-${++seq}`, ...extra } });
    await order("Siêu âm khớp gối", 150000, { status: "RESULTED", startedBy: doctorId, startedAt: new Date(), resultedBy: doctorId, resultedAt: new Date(), resultDescription: "Tràn dịch ít", resultText: "Tràn dịch khớp gối nhẹ", clinicalNote: "GHI CHÚ CHỈ ĐỊNH NỘI BỘ" });
    await order("Chụp X-quang", 80000, { status: "RESULTED", startedBy: doctorId, startedAt: new Date(), resultedBy: doctorId, resultedAt: new Date(), resultText: "Không thấy tổn thương xương" });
    await order("Xét nghiệm đã hủy", 999000, { status: "CANCELLED", cancelReason: "Hủy", cancelledBy: doctorId, cancelledAt: new Date() });
    await setPatientAppEnabled(prisma, true);
    await link();
    expect((await post(completeRoute, visit.id)).status).toBe(200);
    const fake = fakeClient();
    await runPatientAppSync(prisma, fake.client);
    const payload = fake.events().find((event) => event.type === "VISIT")!.payload;
    expect(payload.paraclinical).toEqual([
      { name: "Siêu âm khớp gối", status: "RESULTED", price: 150000, description: "Tràn dịch ít", result: "Tràn dịch khớp gối nhẹ" },
      { name: "Chụp X-quang", status: "RESULTED", price: 80000, description: null, result: "Không thấy tổn thương xương" },
    ]);
    expect(payload.bill).toEqual({ serviceFee: 50000, paraclinicalAmount: 230000, prescriptionAmount: 0, total: 280000 });
    const everything = JSON.stringify(fake.events());
    for (const secret of ["GHI CHÚ CHỈ ĐỊNH NỘI BỘ", "Xét nghiệm đã hủy"]) expect(everything).not.toContain(secret);
  });

  it("nhiều thay đổi liên tiếp của một phiếu chỉ gửi MỘT lần với trạng thái hiện tại; version = mã dòng lớn nhất; mở lại thì gửi bản rút lại", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    await post(reopenRoute, visit.id, { reason: "Sửa lại toa" });
    const maxId = Number((await outbox()).at(-1)!.id);
    const fake = fakeClient();
    await runPatientAppSync(prisma, fake.client);
    expect(fake.sent).toHaveLength(1);
    expect(fake.events().map((event) => [event.type, event.status, event.version])).toEqual([["VISIT", "RETRACTED", maxId], ["PRESCRIPTION", "RETRACTED", maxId]]);
    await post(completeRoute, visit.id);
    const again = fakeClient();
    await runPatientAppSync(prisma, again.client);
    expect(again.events().map((event) => event.status)).toEqual(["CONFIRMED", "CONFIRMED"]);
    expect(again.events()[0].version).toBeGreaterThan(maxId);
  });

  it("phiếu bán và hủy phiếu bán gửi PURCHASE ACTIVE rồi VOID, không có tiền", async () => {
    const { visit, line } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: line.id, quantity: 3 }], paymentMethod: "CASH" }, doctorId, "sale-1");
    const first = fakeClient();
    await runPatientAppSync(prisma, first.client);
    const purchase = first.events().find((event) => event.type === "PURCHASE")!;
    expect(purchase).toMatchObject({ externalId: sale.id, status: "ACTIVE", payload: { saleCode: sale.saleCode, lines: [{ medicineName: "Paracetamol 500mg", quantity: 3, unit: "Viên" }] } });
    expect(JSON.stringify(purchase)).not.toMatch(/amount|total|unitPrice|paymentMethod/i);
    await pharmacy.voidSale(sale.id, "Khách đổi ý", doctorId);
    const second = fakeClient();
    await runPatientAppSync(prisma, second.client);
    expect(second.events().map((event) => [event.type, event.status])).toEqual([["PURCHASE", "VOID"]]);
    expect(second.events()[0].version).toBeGreaterThan(purchase.version);
  });

  it("hủy phiếu khám đã hoàn thành gửi bản rút lại cho cả khám và toa", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    await runPatientAppSync(prisma, fakeClient().client);
    expect((await post(cancelRoute, visit.id, { reason: "Nhập nhầm bệnh nhân" })).status).toBe(200);
    const fake = fakeClient();
    await runPatientAppSync(prisma, fake.client);
    expect(fake.events().map((event) => [event.type, event.status])).toEqual([["VISIT", "RETRACTED"], ["PRESCRIPTION", "RETRACTED"]]);
  });

  it("liên kết mới được xác nhận thì đẩy bù lịch sử đã chốt trước đó (khám, toa, mua thuốc), bỏ qua phiếu nháp", async () => {
    const done = await draftVisit();
    await post(completeRoute, done.visit.id);
    const sale = await pharmacy.createSale({ visitId: done.visit.id, items: [{ prescriptionLineId: done.line.id, quantity: 2 }], paymentMethod: "CASH" }, doctorId, "sale-bf");
    const draft = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    expect(await outbox()).toHaveLength(0);
    const linkId = randomUUID();
    const fake = fakeClient({ links: [{ linkId, externalPatientId: patientId, status: "LINKED", changedAt: new Date().toISOString() }] });
    expect(await runPatientAppSync(prisma, fake.client)).toMatchObject({ status: "OK", linksPulled: 1, eventsSent: 3 });
    const sentKeys = fake.events().map((event) => `${event.type}:${event.externalId}`).sort();
    expect(sentKeys).toContain(`VISIT:${done.visit.id}`);
    expect(sentKeys).toContain(`PURCHASE:${sale.id}`);
    expect(sentKeys.some((key) => key.includes(draft.visit.id))).toBe(false);
    // Kéo lại liên kết cũ (đã LINKED) không đẩy bù lần nữa.
    const again = fakeClient({ links: [{ linkId, externalPatientId: patientId, status: "LINKED", changedAt: new Date().toISOString() }] });
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { linksCursor: 0 } });
    expect(await runPatientAppSync(prisma, again.client)).toMatchObject({ eventsSent: 0 });
  });

  it("mất mạng hoặc gói tắt thì giữ nguyên hàng đợi; hết lỗi gửi đủ; dữ liệu bị từ chối quá số lần thì bỏ để không chặn hàng đợi", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await post(completeRoute, visit.id);
    const down = await runPatientAppSync(prisma, fakeClient({ failWith: new PatientApiError("UNREACHABLE", "Không kết nối được.") }).client);
    expect(down).toMatchObject({ status: "ERROR", code: "UNREACHABLE" });
    expect(await outbox()).toHaveLength(1);
    expect(await runPatientAppSync(prisma, fakeClient({ failWith: new PatientApiError("PLAN_DISABLED", "Gói tắt.") }).client)).toMatchObject({ code: "PLAN_DISABLED" });
    expect(await outbox()).toHaveLength(1);
    expect(await runPatientAppSync(prisma, fakeClient().client)).toMatchObject({ status: "OK", eventsSent: 2 });
    expect(await outbox()).toHaveLength(0);

    await post(reopenRoute, visit.id, { reason: "Sửa lại toa" });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (let i = 0; i < MAX_EVENT_ATTEMPTS - 1; i++) {
      expect(await runPatientAppSync(prisma, fakeClient({ failWith: new PatientApiError("BAD_RESPONSE", "Lỗi 400.") }).client)).toMatchObject({ status: "OK", eventsSent: 0 });
      expect(await outbox()).toHaveLength(1);
    }
    await runPatientAppSync(prisma, fakeClient({ failWith: new PatientApiError("BAD_RESPONSE", "Lỗi 400.") }).client);
    spy.mockRestore();
    expect(await outbox()).toHaveLength(0);
  });

  it("phiếu bị xóa trước khi gửi thì bỏ dòng chờ, không lỗi", async () => {
    const { visit } = await draftVisit();
    await setPatientAppEnabled(prisma, true);
    await link();
    await prisma.patientAppOutbox.create({ data: { patientId, entityType: "VISIT", entityId: randomUUID() } });
    await prisma.patientAppOutbox.create({ data: { patientId, entityType: "SALE", entityId: randomUUID() } });
    const fake = fakeClient();
    expect(await runPatientAppSync(prisma, fake.client)).toMatchObject({ status: "OK", eventsSent: 0 });
    expect(await outbox()).toHaveLength(0);
    void visit;
  });
});
