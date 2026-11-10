import { randomUUID } from "node:crypto";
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
async function visit(serviceFee: number, prescriptionAmount: number, number: number) {
  const patient = await prisma.patient.create({ data: { patientCode: `BN${number}`, fullName: `Bệnh nhân ${number}` } });
  const created = await prisma.visit.create({ data: { patientId: patient.id, visitDate: dateOnlyToDate(clinicToday()), createdBy: doctorId, status: "CONFIRMED", serviceFee } });
  await prisma.prescription.create({ data: { visitId: created.id, status: "CONFIRMED", totalAmount: prescriptionAmount } });
  await prisma.queueTicket.create({ data: { queueDate: dateOnlyToDate(clinicToday()), number, patientId: patient.id, visitId: created.id, status: "IN_PROGRESS", createdBy: doctorId } });
  return created.id;
}

describe("tiền phải thu: một công thức, mọi nơi cùng một số", () => {
  it("TypeScript, view SQL, phiếu khám, phòng chờ, thu tiền, công nợ và hai báo cáo cho cùng kết quả", async () => {
    const cases = [{ fee: 100_000, rx: 50_000 }, { fee: 0, rx: 0 }, { fee: 70_000, rx: 0 }, { fee: 0, rx: 250_000 }];
    const ids: string[] = [];
    for (const [index, item] of cases.entries()) ids.push(await visit(item.fee, item.rx, index + 1));
    const expected = cases.map((item) => visitAmountDue({ serviceFee: item.fee, prescriptionAmount: item.rx }));
    expect(expected).toEqual([150_000, 0, 70_000, 250_000]);

    // View SQL
    const view = await prisma.$queryRaw<Array<{ visit_id: string; amount_due: number }>>`SELECT visit_id, amount_due FROM visit_amounts WHERE visit_id = ANY(${ids}::uuid[])`;
    expect(ids.map((id) => Number(view.find((row) => row.visit_id === id)?.amount_due))).toEqual(expected);

    // Chi tiết phiếu khám (totalAmount) và tình hình thu
    for (const [index, id] of ids.entries()) {
      const detail = await (await visitDetailRoute(new Request("http://localhost/x"), ctx(id))).json() as { item: { totalAmount: number; due: number } };
      expect(detail.item.totalAmount).toBe(expected[index]);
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
    expect(debts.items.map((item) => [item.visitId, item.due]).sort()).toEqual([[ids[0], 150_000], [ids[3], 250_000]].sort());

    const actor = { id: doctorId };
    const receivables = await runReport(actor, prisma, { definition: { dataset: "receivables", columns: ["visitCode", "dueAmount", "outstanding"] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, number>> };
    expect(receivables.rows.map((row) => [row.dueAmount, row.outstanding]).sort()).toEqual([[150_000, 140_000], [250_000, 240_000]]);
    const visits = await runReport(actor, prisma, { definition: { dataset: "visits", columns: ["patientCode", "serviceFee", "prescriptionAmount", "totalAmount"] }, page: 1, pageSize: 20 }) as { rows: Array<Record<string, number | string>> };
    const byPatient = Object.fromEntries(visits.rows.map((row) => [row.patientCode, row]));
    for (const [index, item] of cases.entries()) {
      expect(byPatient[`BN${index + 1}`]).toMatchObject({ serviceFee: item.fee, prescriptionAmount: item.rx, totalAmount: expected[index] });
    }
  });
});
