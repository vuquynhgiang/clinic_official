import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as visitDetailRoute } from "@/app/api/clinical/visits/[id]/route";
import { GET as visitListRoute } from "@/app/api/clinical/visits/route";
import { GET as prescriptionRoute } from "@/app/api/clinical/visits/[id]/prescription/route";
import { GET as stockDeductionsRoute } from "@/app/api/clinical/visits/[id]/stock-deductions/route";
import { GET as ordersRoute } from "@/app/api/clinical/visits/[id]/paraclinical-orders/route";
import { GET as attachmentsRoute } from "@/app/api/clinical/visits/[id]/attachments/route";
import { GET as queueRoute } from "@/app/api/clinical/queue/route";
import { GET as bodySitesRoute } from "@/app/api/clinical/patients/[id]/body-sites/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { effectivePermissions } from "@/server/authz/authorize";
import { buildVisitPage } from "@/server/clinical/application/visit-page";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
const mocked = vi.mocked(getCurrentDoctor);
const standalone: EntitlementState = { source: "disabled", entitlement: null };
let doctorId = "";
let visitId = "";
let patientId = "";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const as = (...roles: string[]) => mocked.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles });
const req = (path = "x") => new Request(`http://localhost/${path}`);
type Detail = { item: Record<string, unknown> & { hiddenGroups: string[]; diagnosis: string; reasonForVisit: string; symptoms: string; bodySites: unknown[]; serviceFee: number; totalAmount: number; paraclinicalAmount: number; paraclinicalOpenOrders: number; revisitDate: string | null; patient: { phoneRaw: string | null }; prescription: { totalAmount: number }; cashierEnabled?: boolean; payments?: unknown[] } };
const detail = async () => (await (await visitDetailRoute(req(), ctx(visitId))).json()) as Detail;

beforeEach(async () => {
  process.env.RBAC_MODE = "enforce";
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "h" } });
  doctorId = doctor.id;
  const patient = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "Bệnh nhân 1", phoneRaw: "0900000001" } });
  patientId = patient.id;
  const visit = await prisma.visit.create({ data: { patientId, visitDate: dateOnlyToDate(clinicToday()), createdBy: doctorId, status: "DRAFT", serviceFee: 100_000, reasonForVisit: "Đau đầu", symptoms: "Đau nhiều", examFindings: "Mạch nhanh", diagnosis: "Thiếu máu", conclusion: "Theo dõi", recommendation: "Nghỉ ngơi", revisitDate: dateOnlyToDate(clinicToday()) } });
  visitId = visit.id;
  const prescription = await prisma.prescription.create({ data: { visitId, status: "DRAFT", totalAmount: 50_000, billedWithVisit: true } });
  const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "BOX", active: true, price: 5000 } });
  await prisma.prescriptionLine.create({ data: { prescriptionId: prescription.id, medicineId: medicine.id, quantityBase: 10, unitBaseSnapshot: "BOX", conversionUnitSnapshot: 1, unitPriceSnapshot: 5000 } });
  const service = await prisma.paraclinicalService.create({ data: { code: "XN", name: "Xét nghiệm máu", price: 120_000 } });
  const order = await prisma.paraclinicalOrder.create({ data: { visitId, serviceId: service.id, serviceCode: "XN", serviceName: "Xét nghiệm máu", price: 120_000, orderedBy: doctorId, idempotencyKey: randomUUID() } });
  await prisma.visitAttachment.createMany({ data: [
    { visitId, storageKey: "k1", fileName: "chung.png", contentType: "image/png", size: 1, uploadedBy: doctorId },
    { visitId, orderId: order.id, storageKey: "k2", fileName: "ketqua.png", contentType: "image/png", size: 1, uploadedBy: doctorId },
  ] });
  await prisma.tenantSettings.create({ data: { id: 1, workflowPreset: "FULL", workflowExpress: false, stages: { RECEPTION: true, DOCTOR: true, PARACLINICAL: true, CASHIER: true, DISPENSING: true, SALES: false } } });
  await prisma.queueTicket.create({ data: { queueDate: dateOnlyToDate(clinicToday()), number: 1, patientId, visitId, status: "IN_PROGRESS", createdBy: doctorId, calledAt: new Date() } });
});
afterAll(async () => { process.env.RBAC_MODE = "off"; await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("quyền xem theo nhóm dữ liệu của phiếu khám", () => {
  it("Bác sĩ thấy mọi nhóm", async () => {
    as("DOCTOR");
    const body = await detail();
    expect(body.item).toMatchObject({ hiddenGroups: [], diagnosis: "Thiếu máu", reasonForVisit: "Đau đầu", serviceFee: 100_000, totalAmount: 270_000, paraclinicalAmount: 120_000, paraclinicalOpenOrders: 1 });
    expect(body.item.patient.phoneRaw).toBe("0900000001");
    expect((await prescriptionRoute(req(), ctx(visitId))).status).toBe(200);
    expect((await ordersRoute(req(), ctx(visitId))).status).toBe(200);
  });

  it("Kỹ thuật viên chỉ thấy thông tin chung và cận lâm sàng: không chẩn đoán, lý do khám, toa, tiền", async () => {
    as("TECHNICIAN");
    const body = await detail();
    expect(body.item.hiddenGroups.sort()).toEqual(["billing", "clinical", "prescription"]);
    expect(body.item).toMatchObject({ diagnosis: "", symptoms: "", reasonForVisit: "", bodySites: [], revisitDate: null, serviceFee: 0, totalAmount: 0, paraclinicalAmount: 0, paraclinicalOpenOrders: 1 });
    expect(body.item.prescription.totalAmount).toBe(0);
    expect(body.item.cashierEnabled).toBe(false);
    expect((await prescriptionRoute(req(), ctx(visitId))).status).toBe(403);
    expect((await stockDeductionsRoute(req(), ctx(visitId))).status).toBe(403);
    const orders = await (await ordersRoute(req(), ctx(visitId))).json() as { orders: Array<{ serviceName: string; price: number | null }> };
    expect(orders.orders).toMatchObject([{ serviceName: "Xét nghiệm máu", price: null }]); // biết làm mục nào, không thấy giá
    const files = (await (await attachmentsRoute(req(), ctx(visitId))).json()).items as Array<{ fileName: string }>;
    expect(files.map((file) => file.fileName)).toEqual(["ketqua.png"]); // chỉ tệp kết quả, không có tệp chung của phiếu
    expect((await bodySitesRoute(req(), ctx(patientId))).status).toBe(403);
    const page = await buildVisitPage(prisma, { id: doctorId, username: "u", displayName: "U", sessionId: "s", roles: ["TECHNICIAN"] }, visitId);
    expect(page).toMatchObject({ prescriptionLines: null, billing: null, visit: { diagnosis: "", reasonForVisit: "", totalAmount: 0 } });
  });

  it("Thu ngân thấy chi phí và các dòng tính tiền nhưng không thấy chẩn đoán, toa chi tiết, chỉ định", async () => {
    as("CASHIER");
    const body = await detail();
    expect(body.item.hiddenGroups.sort()).toEqual(["clinical", "paraclinical", "prescription"]);
    expect(body.item).toMatchObject({ diagnosis: "", reasonForVisit: "", serviceFee: 100_000, totalAmount: 270_000, paraclinicalAmount: 120_000, paraclinicalOpenOrders: 0 });
    expect(body.item.cashierEnabled).toBe(true);
    expect((await prescriptionRoute(req(), ctx(visitId))).status).toBe(403);
    expect((await ordersRoute(req(), ctx(visitId))).status).toBe(403);
    expect(((await (await attachmentsRoute(req(), ctx(visitId))).json()).items as unknown[]).length).toBe(0);
    const page = await buildVisitPage(prisma, { id: doctorId, username: "u", displayName: "U", sessionId: "s", roles: ["CASHIER"] }, visitId);
    expect(page?.prescriptionLines).toBeNull();
    expect(page?.billing?.lines).toEqual([
      { label: "Phí khám", quantity: 1, unitPrice: 100_000, amount: 100_000 },
      { label: "Xét nghiệm máu", quantity: 1, unitPrice: 120_000, amount: 120_000 },
      { label: "Paracetamol", quantity: 10, unitPrice: 5000, amount: 50_000 },
    ]);
  });

  it("Dược sĩ thấy toa (thuốc và số lượng, không giá) nhưng không thấy chẩn đoán và tiền", async () => {
    as("PHARMACIST");
    const body = await detail();
    expect(body.item.hiddenGroups.sort()).toEqual(["billing", "clinical", "paraclinical"]);
    expect((await prescriptionRoute(req(), ctx(visitId))).status).toBe(200);
    const page = await buildVisitPage(prisma, { id: doctorId, username: "u", displayName: "U", sessionId: "s", roles: ["PHARMACIST"] }, visitId);
    expect(page?.prescriptionLines).toMatchObject([{ medicineName: "Paracetamol", quantityBase: 10, unitPrice: null, amount: null }]);
    expect(page?.billing).toBeNull();
  });

  it("Lễ tân không mở được phiếu; danh sách phiếu cũng che nhóm theo quyền", async () => {
    as("RECEPTIONIST");
    expect((await visitDetailRoute(req(), ctx(visitId))).status).toBe(403);
    as("TECHNICIAN");
    const list = await (await visitListRoute(req("api/clinical/visits"))).json() as { items: Array<{ diagnosis: string; totalAmount: number; hiddenGroups: string[] }> };
    expect(list.items[0]).toMatchObject({ diagnosis: "", totalAmount: 0 });
    expect(list.items[0].hiddenGroups).toContain("clinical");
  });

  it("phòng chờ che số tiền khi thiếu quyền xem chi phí", async () => {
    await prisma.visit.update({ where: { id: visitId }, data: { status: "CONFIRMED" } });
    await prisma.paraclinicalOrder.updateMany({ data: { status: "RESULTED", resultText: "ok", resultedAt: new Date() } });
    const queue = async () => await (await queueRoute(req("api/clinical/queue"))).json() as { hiddenGroups: string[]; items: Array<{ amountDue: number; status: string }> };
    as("RECEPTIONIST");
    const hidden = await queue();
    expect(hidden.hiddenGroups).toContain("billing");
    expect(hidden.items[0]).toMatchObject({ status: "AWAITING_PAYMENT", amountDue: 0 });
    as("CASHIER");
    expect((await queue()).items[0]).toMatchObject({ amountDue: 270_000 });
  });

  it("RBAC tắt: mọi nhóm hiện như trước; shadow cũng không che", async () => {
    process.env.RBAC_MODE = "off";
    as("TECHNICIAN");
    expect((await detail()).item).toMatchObject({ hiddenGroups: [], diagnosis: "Thiếu máu" });
    process.env.RBAC_MODE = "shadow";
    expect((await detail()).item).toMatchObject({ hiddenGroups: [], diagnosis: "Thiếu máu" });
  });
});

describe("ghi được một nhóm thì xem được nhóm đó", () => {
  it("quyền ghi kéo theo quyền xem dù vai trò bị chỉnh bỏ tick quyền xem", () => {
    const overrides = { DOCTOR: ["visit.view", "visit.write"], CASHIER: ["visit.view", "payment.collect"], TECHNICIAN: ["visit.view", "paraclinical.perform"], PHARMACIST: ["visit.view", "visit.complete"] } as const;
    const view = (role: string) => new Set(effectivePermissions({ roles: [role] }, standalone, overrides));
    expect(view("DOCTOR")).toEqual(expect.objectContaining(new Set(["visit.clinical.view", "prescription.view", "paraclinical.view"])));
    expect(view("CASHIER").has("billing.view")).toBe(true);
    expect(view("TECHNICIAN").has("paraclinical.view")).toBe(true);
    expect(view("PHARMACIST").has("prescription.view")).toBe(true);
    expect(view("TECHNICIAN").has("visit.clinical.view")).toBe(false);
  });
});
