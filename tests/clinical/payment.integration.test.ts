import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute } from "@/app/api/clinical/queue/route";
import { GET as visitDetailRoute } from "@/app/api/clinical/visits/[id]/route";
import { runReport } from "@/server/reports/application/report-service";
import { POST as collectRoute } from "@/app/api/clinical/visits/[id]/payment/route";
import { POST as voidRoute } from "@/app/api/clinical/visits/[id]/payment/void/route";
import { POST as reopenRoute } from "@/app/api/clinical/visits/[id]/reopen/route";
import { POST as cancelVisitRoute } from "@/app/api/clinical/visits/[id]/cancel/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let visitId = "";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (body?: unknown, key: string | null = randomUUID()) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body ?? {}) });
const collect = (method: unknown = "CASH", key: string | null = randomUUID(), id = visitId) => collectRoute(request({ method }, key), ctx(id));
const voidPayment = (reason: unknown = "Nhầm hình thức", key: string | null = randomUUID(), id = visitId) => voidRoute(request({ reason }, key), ctx(id));
type Item = { status: string; amountDue: number; payment: { amount: number; method: string } | null };
const queue = async () => (await (await listRoute(new Request("http://localhost/api/clinical/queue"))).json()) as { items: Item[]; cashierEnabled: boolean };

async function setWorkflow(stages: Record<string, boolean>, express: boolean) {
  await prisma.tenantSettings.upsert({ where: { id: 1 }, create: { id: 1, workflowPreset: "LEAN", workflowExpress: express, stages }, update: { workflowPreset: "LEAN", workflowExpress: express, stages } });
}
const lean = { RECEPTION: true, DOCTOR: true, PARACLINICAL: false, CASHIER: true, DISPENSING: false, SALES: false };

beforeEach(async () => {
  process.env.RBAC_MODE = "off";
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "h" } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
  const patient = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "Bệnh nhân 1" } });
  const visit = await prisma.visit.create({ data: { patientId: patient.id, visitDate: dateOnlyToDate(clinicToday()), createdBy: doctor.id, status: "CONFIRMED", serviceFee: 100_000 } });
  visitId = visit.id;
  await prisma.prescription.create({ data: { visitId, status: "CONFIRMED", totalAmount: 50_000 } });
  await prisma.queueTicket.create({ data: { queueDate: dateOnlyToDate(clinicToday()), number: 1, patientId: patient.id, visitId, status: "IN_PROGRESS", createdBy: doctor.id, calledAt: new Date() } });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("chặng Thu ngân trên phòng chờ", () => {
  it("Express (mặc định) hoặc chưa bật chặng: phiếu hoàn thành là Xong, không có cột thu ngân", async () => {
    expect(await queue()).toMatchObject({ cashierEnabled: false, items: [{ status: "DONE" }] });
    await setWorkflow({ ...lean, CASHIER: true }, true); // Express: một người làm mọi chặng
    expect((await queue()).cashierEnabled).toBe(false);
    await setWorkflow({ ...lean, CASHIER: false }, false);
    expect((await queue()).cashierEnabled).toBe(false);
  });

  it("Gọn: hoàn thành xong chờ thu ngân với số tiền tính từ phiếu; thu xong thì Xong kèm khoản thu", async () => {
    await setWorkflow(lean, false);
    expect(await queue()).toMatchObject({ cashierEnabled: true, items: [{ status: "AWAITING_PAYMENT", amountDue: 150_000, payment: null }] });
    const response = await collect("TRANSFER");
    expect(response.status).toBe(201);
    expect((await response.json()).item).toMatchObject({ amount: 150_000, method: "TRANSFER", status: "PAID" });
    expect((await queue()).items[0]).toMatchObject({ status: "DONE", payment: { amount: 150_000, method: "TRANSFER" } });
    expect(await prisma.auditEvent.count({ where: { action: "PAYMENT_COLLECTED" } })).toBe(1);
  });
});

describe("chi tiết phiếu khám", () => {
  it("hiện trạng thái thu tiền khi quy trình có chặng Thu ngân; Express thì không có khoản thu", async () => {
    type Detail = { item: { cashierEnabled: boolean; payment: { amount: number; method: string } | null } };
    const detail = async () => (await (await visitDetailRoute(new Request("http://localhost/x"), ctx(visitId))).json()) as Detail;
    expect((await detail()).item).toMatchObject({ cashierEnabled: false, payment: null });
    await setWorkflow(lean, false);
    expect((await detail()).item).toMatchObject({ cashierEnabled: true, payment: null });
    await collect("CARD");
    expect((await detail()).item).toMatchObject({ cashierEnabled: true, payment: { amount: 150_000, method: "CARD" } });
  });
});

describe("số phiếu thu và nguồn dữ liệu Thu ngân", () => {
  it("mỗi khoản thu có số phiếu thu PTddMMyy-NNN tăng dần; thu lại sau khi hủy được số mới", async () => {
    const first = (await (await collect()).json()).item as { receiptCode: string };
    expect(first.receiptCode).toMatch(/^PT\d{6}-001$/);
    await voidPayment();
    expect(((await (await collect()).json()).item as { receiptCode: string }).receiptCode).toMatch(/^PT\d{6}-002$/);
  });
  it("dataset payments: đối soát theo hình thức chỉ tính khoản đang hiệu lực, ngày thu theo giờ phòng khám", async () => {
    await collect("TRANSFER");
    const actor = { id: doctorId };
    const grouped = await runReport(actor, prisma, { definition: { dataset: "payments", dateFilter: { field: "paidDate", preset: "today" }, filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }] }, groupBy: ["method"], summaries: [{ field: "amount", fn: "sum" }] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, unknown>> };
    expect(grouped.rows).toEqual([expect.objectContaining({ method: "TRANSFER", amount_sum: 150_000 })]);
    await voidPayment();
    const after = await runReport(actor, prisma, { definition: { dataset: "payments", filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }] }, columns: ["receiptCode"] }, page: 1, pageSize: 20 }) as { totalRows: number };
    expect(after.totalRows).toBe(0);
  });
});

describe("thu tiền", () => {
  it("số tiền do backend tính, client không gửi được; hình thức sai hoặc thiếu khóa idempotency bị từ chối", async () => {
    expect((await collectRoute(request({ method: "CASH", amount: 1 }), ctx(visitId))).status).toBe(400);
    expect((await collect("VANG")).status).toBe(400);
    expect((await collect("CASH", null)).status).toBe(400);
    expect(await prisma.visitPayment.count()).toBe(0);
  });
  it("gọi lại cùng khóa trả đúng khoản thu cũ; khóa khác hoặc khác hình thức thì 409; không tạo thêm", async () => {
    const key = randomUUID();
    const first = await collect("CASH", key);
    const again = await collect("CASH", key);
    expect(again.status).toBe(200);
    expect((await again.json()).item.id).toBe((await first.json()).item.id);
    expect((await collect("CASH")).status).toBe(409);
    expect((await collect("CARD", key)).status).toBe(409);
    expect(await prisma.visitPayment.count()).toBe(1);
  });
  it("đồng thời: đúng một khoản thu", async () => {
    const results = await Promise.all([collect(), collect(), collect()]);
    expect(results.filter((response) => response.status === 201)).toHaveLength(1);
    expect(await prisma.visitPayment.count({ where: { status: "PAID" } })).toBe(1);
  });
  it("chỉ thu phiếu đã hoàn thành; phiếu không tồn tại 404", async () => {
    await prisma.visit.update({ where: { id: visitId }, data: { status: "DRAFT" } });
    expect((await collect()).status).toBe(409);
    expect((await collect("CASH", randomUUID(), randomUUID())).status).toBe(404);
  });
  it("dòng mua ngoài không vào tiền phải thu (tính theo tiền toa đã lưu)", async () => {
    await prisma.prescription.update({ where: { visitId }, data: { totalAmount: 0 } });
    expect((await (await collect()).json()).item.amount).toBe(100_000);
  });
});

describe("hủy khoản thu và liên hệ với mở lại, hủy phiếu", () => {
  it("đã thu thì mở lại và hủy phiếu bị chặn 409 cho tới khi hủy khoản thu", async () => {
    await collect();
    expect((await reopenRoute(request({ reason: "Sửa toa" }), ctx(visitId))).status).toBe(409);
    expect((await cancelVisitRoute(request({ reason: "Nhầm" }), ctx(visitId))).status).toBe(409);
    expect((await voidPayment()).status).toBe(200);
    expect((await reopenRoute(request({ reason: "Sửa toa" }), ctx(visitId))).status).toBe(200);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visitId } })).status).toBe("DRAFT");
  });
  it("hủy thu giữ dòng làm lịch sử, cần lý do, gọi lại cùng khóa trả cùng kết quả, rồi thu lại được", async () => {
    await collect();
    expect((await voidPayment("")).status).toBe(400);
    const key = randomUUID();
    const voided = await voidPayment("Thu nhầm", key);
    expect((await voided.json()).item).toMatchObject({ status: "VOIDED" });
    expect((await voidPayment("Thu nhầm", key)).status).toBe(200);
    expect((await voidPayment("Lần nữa")).status).toBe(409);
    expect((await collect()).status).toBe(201);
    expect(await prisma.visitPayment.count()).toBe(2);
    expect(await prisma.visitPayment.count({ where: { status: "PAID" } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { action: "PAYMENT_VOIDED" } })).toBe(1);
  });
});

describe("phân quyền thanh toán", () => {
  it("Thu ngân thu được nhưng không hủy được; Quản lý cả hai; Bác sĩ không thu", async () => {
    process.env.RBAC_MODE = "enforce";
    const as = (roles: string[]) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "TK", sessionId: "s", roles });
    as(["DOCTOR"]);
    expect((await collect()).status).toBe(403);
    as(["CASHIER"]);
    expect((await collect()).status).toBe(201);
    expect((await voidPayment()).status).toBe(403);
    as(["MANAGER"]);
    expect((await voidPayment()).status).toBe(200);
    process.env.RBAC_MODE = "off";
  });
});
