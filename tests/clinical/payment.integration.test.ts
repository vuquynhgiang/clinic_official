import { randomUUID } from "node:crypto";
import { upsertBy } from "@/server/shared/upsert";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute } from "@/app/api/clinical/queue/route";
import { GET as debtsRoute } from "@/app/api/clinical/debts/route";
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
type Item = { status: string; amountDue: number; paid: number; paymentCount: number; outstanding: number };
const queue = async () => (await (await listRoute(new Request("http://localhost/api/clinical/queue"))).json()) as { items: Item[]; cashierEnabled: boolean };

async function setWorkflow(stages: Record<string, boolean>, express: boolean) {
  await upsertBy(prisma.tenantSettings, { id: 1 }, { id: 1, workflowPreset: "LEAN", workflowExpress: express, stages }, { workflowPreset: "LEAN", workflowExpress: express, stages });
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
  await prisma.prescription.create({ data: { visitId, status: "CONFIRMED", totalAmount: 50_000, billedWithVisit: true } });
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
    expect(await queue()).toMatchObject({ cashierEnabled: true, items: [{ status: "AWAITING_PAYMENT", amountDue: 150_000, paid: 0, paymentCount: 0, outstanding: 150_000 }] });
    const response = await collect("TRANSFER");
    expect(response.status).toBe(201);
    expect((await response.json()).item).toMatchObject({ amount: 150_000, method: "TRANSFER", status: "PAID" });
    expect((await queue()).items[0]).toMatchObject({ status: "DONE", paid: 150_000, paymentCount: 1, outstanding: 0 });
    expect(await prisma.auditEvent.count({ where: { action: "PAYMENT_COLLECTED" } })).toBe(1);
  });
});

describe("chi tiết phiếu khám", () => {
  type Detail = { item: { cashierEnabled: boolean; paymentEnabled: boolean; due: number; paid: number; outstanding: number; payments: Array<{ amount: number; method: string | null }> } };
  const detail = async () => (await (await visitDetailRoute(new Request("http://localhost/x"), ctx(visitId))).json()) as Detail;

  it("Express (D53): không có cột Chờ thu ngân nhưng thu được ngay trên phiếu", async () => {
    expect((await detail()).item).toMatchObject({ cashierEnabled: false, paymentEnabled: true, due: 150_000, paid: 0, outstanding: 150_000, payments: [] });
    expect((await collect("CASH")).status).toBe(201);
    expect((await detail()).item).toMatchObject({ paymentEnabled: true, paid: 150_000, outstanding: 0, payments: [{ amount: 150_000, method: "CASH" }] });
    expect(await queue()).toMatchObject({ cashierEnabled: false, items: [{ status: "DONE" }] });
  });

  it("mẫu Gọn tắt chặng Thu ngân: không thu trên phiếu", async () => {
    await setWorkflow({ ...lean, CASHIER: false }, false);
    expect((await detail()).item).toMatchObject({ cashierEnabled: false, paymentEnabled: false, payments: [] });
  });

  it("hiện trạng thái thu tiền khi quy trình có chặng Thu ngân", async () => {
    await setWorkflow(lean, false);
    expect((await detail()).item).toMatchObject({ cashierEnabled: true, paymentEnabled: true, due: 150_000, paid: 0, outstanding: 150_000, payments: [] });
    await collect("CARD");
    expect((await detail()).item).toMatchObject({ cashierEnabled: true, paid: 150_000, outstanding: 0, payments: [{ amount: 150_000, method: "CARD" }] });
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
  it("bỏ trống số tiền thì thu đủ do backend tính; hình thức sai, thiếu khóa idempotency, trường lạ bị từ chối", async () => {
    expect((await collectRoute(request({ method: "CASH", bogus: 1 }), ctx(visitId))).status).toBe(400);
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

const pay = (body: unknown, key: string | null = randomUUID(), id = visitId) => collectRoute(request(body, key), ctx(id));

describe("thu một phần và công nợ", () => {
  it("thu thấp hơn lần đầu cần xác nhận ghi nợ; vượt phần còn phải thu thì 400", async () => {
    expect((await pay({ method: "CASH", amount: 50_000 })).status).toBe(400);
    expect((await pay({ method: "CASH", amount: 150_001, leaveDebt: true })).status).toBe(400);
    expect((await pay({ amount: 50_000, leaveDebt: true })).status).toBe(400); // thiếu hình thức
    expect(await prisma.visitPayment.count()).toBe(0);
    const response = await pay({ method: "CASH", amount: 50_000, leaveDebt: true, note: "Trả phần còn lại tuần sau" });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ item: { amount: 50_000, status: "PAID" }, summary: { due: 150_000, paid: 50_000, outstanding: 100_000 } });
  });
  it("thu nợ nhiều đợt: tổng không vượt phải thu, đủ thì chặn thu thêm, mỗi đợt có số phiếu riêng", async () => {
    await pay({ method: "CASH", amount: 50_000, leaveDebt: true });
    const second = await pay({ method: "TRANSFER", amount: 60_000 }); // lần sau không cần xác nhận ghi nợ lại
    expect(second.status).toBe(201);
    expect((await pay({ method: "CASH", amount: 40_001 })).status).toBe(400);
    expect((await pay({ method: "CARD" })).status).toBe(201); // mặc định thu đủ phần còn nợ 40.000
    expect((await pay({ method: "CASH", amount: 1 })).status).toBe(409);
    const rows = await prisma.visitPayment.findMany({ where: { visitId }, orderBy: { paidAt: "asc" } });
    expect(rows.map((row) => row.amount)).toEqual([50_000, 60_000, 40_000]);
    expect(new Set(rows.map((row) => row.receiptCode)).size).toBe(3);
  });
  it("ghi nợ toàn bộ: chỉ lần đầu, cần xác nhận và lý do, không có hình thức và không có phiếu thu", async () => {
    expect((await pay({ amount: 0 })).status).toBe(400);
    expect((await pay({ amount: 0, leaveDebt: true })).status).toBe(400);
    expect((await pay({ method: "CASH", amount: 0, leaveDebt: true, note: "Nợ" })).status).toBe(400);
    const response = await pay({ amount: 0, leaveDebt: true, note: "Bệnh nhân hẹn trả sau" });
    expect(response.status).toBe(201);
    expect((await response.json()).item).toMatchObject({ amount: 0, method: null, receiptCode: null });
    expect((await pay({ amount: 0, leaveDebt: true, note: "Lần hai" })).status).toBe(400);
    expect((await pay({ method: "CASH", amount: 150_000 })).status).toBe(201); // trả nợ một lần
  });
  it("phiếu miễn phí (phải thu 0 đồng): xác nhận 0 đồng một lần để rời cột Chờ thu ngân, không thành công nợ", async () => {
    await setWorkflow(lean, false);
    await prisma.visit.update({ where: { id: visitId }, data: { serviceFee: 0 } });
    await prisma.prescription.update({ where: { visitId }, data: { totalAmount: 0 } });
    expect((await queue()).items[0]).toMatchObject({ status: "AWAITING_PAYMENT", amountDue: 0 });
    expect((await pay({ method: "CASH", amount: 0 })).status).toBe(400);
    expect((await pay({ amount: 0 })).status).toBe(201);
    expect((await queue()).items[0]).toMatchObject({ status: "DONE", paid: 0, paymentCount: 1, outstanding: 0 });
    expect((await pay({ amount: 0 })).status).toBe(409);
    expect((await (await debtsRoute(new Request("http://localhost/api/clinical/debts"))).json()).total).toBe(0);
  });
  it("phòng chờ: có khoản thu thì rời cột Chờ thu ngân, còn nợ hiện ở outstanding; danh sách công nợ và báo cáo khớp", async () => {
    await setWorkflow(lean, false);
    await pay({ method: "CASH", amount: 50_000, leaveDebt: true });
    expect((await queue()).items[0]).toMatchObject({ status: "DONE", paid: 50_000, paymentCount: 1, outstanding: 100_000 });
    const debts = await (await debtsRoute(new Request("http://localhost/api/clinical/debts"))).json() as { items: Array<{ visitId: string; due: number; paid: number; outstanding: number }>; total: number; totalOutstanding: number };
    expect(debts).toMatchObject({ total: 1, totalOutstanding: 100_000, items: [{ visitId, due: 150_000, paid: 50_000, outstanding: 100_000 }] });
    expect((await (await debtsRoute(new Request("http://localhost/api/clinical/debts?search=KhongCoAi"))).json()).total).toBe(0);
    const report = await runReport({ id: doctorId }, prisma, { definition: { dataset: "receivables", filters: { match: "all", rules: [{ field: "outstanding", op: "gt", value: 0 }] }, columns: ["patientName", "outstanding"] }, page: 1, pageSize: 20 }) as { totalRows: number; rows: Array<Record<string, unknown>> };
    expect(report.rows).toEqual([expect.objectContaining({ outstanding: 100_000 })]);
    await pay({ method: "CASH" }); // trả hết nợ
    expect((await (await debtsRoute(new Request("http://localhost/api/clinical/debts"))).json()).total).toBe(0);
  });
  it("hủy một khoản trong nhiều khoản cần chỉ rõ paymentId; còn khoản thu thì vẫn chặn mở lại phiếu", async () => {
    await pay({ method: "CASH", amount: 50_000, leaveDebt: true });
    await pay({ method: "TRANSFER", amount: 20_000 });
    expect((await voidPayment("Nhầm")).status).toBe(400);
    const [first, second] = await prisma.visitPayment.findMany({ where: { visitId }, orderBy: { paidAt: "asc" } });
    expect((await voidRoute(request({ reason: "Nhầm", paymentId: randomUUID() }), ctx(visitId))).status).toBe(404);
    expect((await voidRoute(request({ reason: "Nhầm", paymentId: second.id }), ctx(visitId))).status).toBe(200);
    expect((await reopenRoute(request({ reason: "Sửa" }), ctx(visitId))).status).toBe(409);
    expect((await voidRoute(request({ reason: "Nhầm" }), ctx(visitId))).status).toBe(200); // còn đúng một khoản nên không cần paymentId
    expect((await prisma.visitPayment.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("VOIDED");
    expect((await reopenRoute(request({ reason: "Sửa" }), ctx(visitId))).status).toBe(200);
  });
  it("thu đồng thời hai đợt vừa đủ: tổng không bao giờ vượt phải thu", async () => {
    await pay({ method: "CASH", amount: 50_000, leaveDebt: true });
    const results = await Promise.all([pay({ method: "CASH", amount: 100_000 }), pay({ method: "CASH", amount: 100_000 })]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await prisma.visitPayment.aggregate({ where: { visitId, status: "PAID" }, _sum: { amount: true } }))._sum.amount).toBe(150_000);
  });
  it("Thu ngân không có quyền xem công nợ khi thiếu payment.collect", async () => {
    process.env.RBAC_MODE = "enforce";
    mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "TK", sessionId: "s", roles: ["DOCTOR"] });
    expect((await debtsRoute(new Request("http://localhost/api/clinical/debts"))).status).toBe(403);
    mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "TK", sessionId: "s", roles: ["CASHIER"] });
    expect((await debtsRoute(new Request("http://localhost/api/clinical/debts"))).status).toBe(200);
    process.env.RBAC_MODE = "off";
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
