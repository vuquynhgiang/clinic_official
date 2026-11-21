import { randomUUID } from "node:crypto";
import { upsertBy } from "@/server/shared/upsert";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as debtsRoute } from "@/app/api/clinical/debts/route";
import { GET as listRoute } from "@/app/api/clinical/queue/route";
import { GET as paymentInfoRoute, POST as collectRoute } from "@/app/api/clinical/visits/[id]/payment/route";
import { GET as visitDetailRoute } from "@/app/api/clinical/visits/[id]/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { runReport } from "@/server/reports/application/report-service";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { visitAmountDue } from "@/shared/visit-amount";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => ({ source: "disabled", entitlement: null }) }));

const prisma = getPrismaClient();
let doctorId = "";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  process.env.RBAC_MODE = "off";
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "h" } });
  doctorId = doctor.id;
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
  await prisma.tenantSettings.create({ data: { id: 1, workflowPreset: "LEAN", workflowExpress: false, stages: { RECEPTION: true, DOCTOR: true, PARACLINICAL: false, CASHIER: true, DISPENSING: false, SALES: false } } });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

/** Phiếu hoàn thành với phí khám, tiền toa cho trước (mọi phiếu đều có toa, có thể 0 đồng); có ticket phòng chờ hôm nay. */
async function visit(serviceFee: number, prescriptionAmount: number, number: number, orders: Array<{ price: number; status?: "ORDERED" | "RESULTED" | "CANCELLED" }> = []) {
  const patient = await prisma.patient.create({ data: { patientCode: `BN${number}`, fullName: `Bệnh nhân ${number}` } });
  const created = await prisma.visit.create({ data: { patientId: patient.id, visitDate: dateOnlyToDate(clinicToday()), createdBy: doctorId, status: "CONFIRMED", serviceFee } });
  await prisma.prescription.create({ data: { visitId: created.id, status: "CONFIRMED", totalAmount: prescriptionAmount, billedWithVisit: true } });
  await prisma.queueTicket.create({ data: { queueDate: dateOnlyToDate(clinicToday()), number, patientId: patient.id, visitId: created.id, status: "IN_PROGRESS", createdBy: doctorId } });
  if (orders.length > 0) {
    const service = await upsertBy(prisma.paraclinicalService, { code: "XN" }, { code: "XN", name: "Xét nghiệm", price: 1 }, {});
    for (const [index, order] of orders.entries()) {
      const status = order.status ?? "ORDERED";
      await prisma.paraclinicalOrder.create({ data: { visitId: created.id, serviceId: service.id, serviceCode: "XN", serviceName: "Xét nghiệm", price: order.price, status, orderedBy: doctorId, idempotencyKey: randomUUID(), ...(status === "RESULTED" ? { resultText: "ok", resultedAt: new Date(), resultedBy: doctorId } : {}), ...(status === "CANCELLED" ? { cancelReason: "x", cancelledAt: new Date() } : {}), orderedAt: new Date(Date.now() - (index + 1) * 60_000) } });
    }
  }
  return created.id;
}

describe("tiền phải thu: một công thức, mọi nơi cùng một số", () => {
  it("TypeScript, view SQL, phiếu khám, phòng chờ, thu tiền, công nợ và hai báo cáo cho cùng kết quả", async () => {
    const cases = [{ fee: 100_000, rx: 50_000, cls: [{ price: 30_000 }, { price: 20_000, status: "RESULTED" as const }, { price: 99_000, status: "CANCELLED" as const }] }, { fee: 0, rx: 0, cls: [] }, { fee: 70_000, rx: 0, cls: [] }, { fee: 0, rx: 250_000, cls: [{ price: 5_000 }] }];
    const ids: string[] = [];
    for (const [index, item] of cases.entries()) ids.push(await visit(item.fee, item.rx, index + 1, item.cls));
    const clsOf = (item: (typeof cases)[number]) => item.cls.filter((order) => order.status !== "CANCELLED").reduce((total, order) => total + order.price, 0);
    const expected = cases.map((item) => visitAmountDue({ serviceFee: item.fee, prescriptionAmount: item.rx, paraclinicalAmount: clsOf(item) }));
    expect(expected).toEqual([200_000, 0, 70_000, 255_000]); // chỉ định đã hủy không tính

    // View SQL
    const view = await prisma.$queryRaw<Array<{ visit_id: string; amount_due: number }>>`SELECT visit_id, amount_due FROM visit_amounts WHERE visit_id = ANY(${ids}::uuid[])`;
    expect(ids.map((id) => Number(view.find((row) => row.visit_id === id)?.amount_due))).toEqual(expected);

    // Chi tiết phiếu khám (totalAmount) và tình hình thu
    for (const [index, id] of ids.entries()) {
      const detail = await (await visitDetailRoute(new Request("http://localhost/x"), ctx(id))).json() as { item: { totalAmount: number; paraclinicalAmount: number; due: number } };
      expect(detail.item.totalAmount).toBe(expected[index]);
      expect(detail.item.paraclinicalAmount).toBe(clsOf(cases[index]));
      expect(detail.item.due).toBe(expected[index]);
      expect(((await (await paymentInfoRoute(new Request("http://localhost/x"), ctx(id))).json()) as { due: number }).due).toBe(expected[index]);
    }

    // Phòng chờ
    const queue = await (await listRoute(new Request("http://localhost/api/clinical/queue"))).json() as { items: Array<{ visitId: string; amountDue: number }> };
    expect(ids.map((id) => queue.items.find((item) => item.visitId === id)?.amountDue)).toEqual(expected);

    // Công nợ: thu một phần hai phiếu có tiền rồi so với báo cáo và danh sách
    for (const index of [0, 3]) {
      const response = await collectRoute(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": randomUUID() }, body: JSON.stringify({ method: "CASH", amount: 10_000, leaveDebt: true }) }), ctx(ids[index]));
      expect(response.status).toBe(201);
    }
    const debts = await (await debtsRoute(new Request("http://localhost/api/clinical/debts"))).json() as { items: Array<{ visitId: string; due: number }> };
    expect(debts.items.map((item) => [item.visitId, item.due]).sort()).toEqual([[ids[0], 200_000], [ids[3], 255_000]].sort());

    const actor = { id: doctorId };
    const receivables = await runReport(actor, prisma, { definition: { dataset: "receivables", columns: ["visitCode", "dueAmount", "outstanding"] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, number>> };
    expect(receivables.rows.map((row) => [row.dueAmount, row.outstanding]).sort()).toEqual([[200_000, 190_000], [255_000, 245_000]]);
    const visits = await runReport(actor, prisma, { definition: { dataset: "visits", columns: ["patientCode", "serviceFee", "prescriptionAmount", "paraclinicalAmount", "totalAmount"] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, number | string>> };
    const byPatient = Object.fromEntries(visits.rows.map((row) => [row.patientCode, row]));
    for (const [index, item] of cases.entries()) {
      expect(byPatient[`BN${index + 1}`]).toMatchObject({ serviceFee: item.fee, prescriptionAmount: item.rx, paraclinicalAmount: clsOf(item), totalAmount: expected[index] });
    }
  });
});

describe("báo cáo chỉ định cận lâm sàng", () => {
  it("đếm theo dịch vụ, thời gian từ chỉ định đến có kết quả chỉ tính chỉ định đã có kết quả", async () => {
    await visit(10_000, 0, 1, [{ price: 30_000, status: "RESULTED" }, { price: 20_000 }, { price: 5_000, status: "CANCELLED" }]);
    const actor = { id: doctorId };
    const grouped = await runReport(actor, prisma, { definition: { dataset: "paraclinical_orders", groupBy: ["status"], summaries: [{ field: "price", fn: "sum" }], orderBy: [{ field: "status", dir: "asc" }] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, unknown>> };
    expect(grouped.rows.map((row) => [row.status, row.count, row.price_sum])).toEqual([["CANCELLED", 1, 5_000], ["ORDERED", 1, 20_000], ["RESULTED", 1, 30_000]]);
    const turnaround = await runReport(actor, prisma, { definition: { dataset: "paraclinical_orders", columns: ["status", "turnaroundMinutes"], orderBy: [{ field: "status", dir: "asc" }] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, unknown>> };
    expect(turnaround.rows.map((row) => [row.status, row.turnaroundMinutes === null ? null : typeof row.turnaroundMinutes])).toEqual([["CANCELLED", null], ["ORDERED", null], ["RESULTED", "number"]]);
  });
});
