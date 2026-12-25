import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { POST as reopenRoute } from "@/app/api/clinical/visits/[id]/reopen/route";
import { POST as cancelRoute } from "@/app/api/clinical/visits/[id]/cancel/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { createPrescriptionLine } from "@/server/clinical/application/prescription-service";
import { createVisit } from "@/server/clinical/application/visit-service";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { POST as previewRoute } from "@/app/api/pharmacy/preview/route";
import { PrismaPaymentRepository } from "@/server/clinical/adapters/prisma-payment-repository";
import { runReport } from "@/server/reports/application/report-service";

import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const pharmacy = new PrismaPharmacyRepository(prisma);
const prescriptions = new PrismaPrescriptionRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let seq = 0;
const iso = (offset: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const TODAY = iso(0);

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

async function newVisit() {
  seq += 1;
  const patient = await createPatient({ fullName: `BN quầy dược ${seq}`, gender: "Nữ", birthDate: "1988-01-01", birthYear: null, phoneRaw: `09000050${String(seq).padStart(2, "0")}`, address: null, notes: null }, doctorId, new PrismaPatientRepository(prisma), { idempotencyKey: `p-ph-${seq}` });
  return createVisit({ patientId: patient.id, visitDate: TODAY, serviceFee: 50000 }, doctorId, new PrismaVisitRepository(prisma), { idempotencyKey: `v-ph-${seq}`, today: TODAY });
}
const med = (name: string, price = 1000) => prisma.medicine.create({ data: { name, unitBase: "PIECE", price, conversionUnit: 1, prescribingUnit: "Viên" } });
// Dời hạn thêm 365 ngày: lô ≤ 90 ngày tới hạn buộc kê "mua ngoài" (prescription-expiry); giữ nguyên thứ tự hạn để FEFO vẫn được kiểm tra.
async function addStock(medicineId: string, lot: string, expiry: string, qty: number, code: string) {
  const location = await prisma.location.create({ data: { code, warehouse: `Kho ${code}`, storageType: "THUONG" } });
  const l = await prisma.lot.create({ data: { medicineId, lotNumber: lot, expiredDate: new Date(Date.parse(`${expiry}T00:00:00.000Z`) + 365 * 86_400_000), firstReceivedDate: new Date(`${iso(-30)}T00:00:00.000Z`) } });
  return prisma.stockByLocation.create({ data: { medicineId, lotId: l.id, locationId: location.id, qtyOnHand: qty } });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (route: typeof completeRoute, id: string, key: string, body: unknown = {}) => route(new Request("http://localhost/x", { method: "POST", headers: { "idempotency-key": key, "content-type": "application/json" }, body: JSON.stringify(body) }), params(id));
const qty = async (stockId: string) => (await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stockId } })).qtyOnHand;
let k = 0;

/** Phiếu đã hoàn thành có hai thuốc, mỗi thuốc 10 đơn vị, đơn giá 1000 và 2000. */
async function completedVisit() {
  const visit = await newVisit();
  const a = await med("Thuốc A", 1000);
  const b = await med("Thuốc B", 2000);
  const lineA = (await createPrescriptionLine(visit.id, { medicineId: a.id, quantityBase: 10 }, doctorId, prescriptions)).lines[0];
  const lineB = (await createPrescriptionLine(visit.id, { medicineId: b.id, quantityBase: 10 }, doctorId, prescriptions)).lines.find((line) => line.medicineId === b.id)!;
  const stockA = await addStock(a.id, "LOT-A", iso(90), 25, `LOC-A${seq}`);
  const stockB = await addStock(b.id, "LOT-B", iso(90), 4, `LOC-B${seq}`);
  expect((await post(completeRoute, visit.id, `c-${++k}`)).status).toBe(200);
  return { visit, lineA, lineB, stockA, stockB };
}

describe("hoàn thành phiếu khám không còn trừ kho hay tính tiền thuốc", () => {
  it("không trừ kho, không thiếu tồn cũng chặn, tiền phải thu chỉ gồm phí khám", async () => {
    const { visit, stockA, stockB } = await completedVisit();
    expect(await qty(stockA.id)).toBe(25);
    expect(await qty(stockB.id)).toBe(4);
    expect(await prisma.inventoryLedger.count({ where: { type: "XUAT" } })).toBe(0);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).status).toBe("CONFIRMED");
    const rx = await prisma.prescription.findUniqueOrThrow({ where: { visitId: visit.id } });
    expect(rx).toMatchObject({ status: "CONFIRMED", billedWithVisit: false });
    expect(rx.totalAmount).toBe(30000); // giá trị kê, không vào tiền phải thu của phiếu
    const [amount] = await prisma.$queryRaw<Array<{ prescription_amount: number; amount_due: number }>>`SELECT prescription_amount, amount_due FROM visit_amounts WHERE visit_id = ${visit.id}::uuid`;
    const fee = (await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).serviceFee;
    expect(amount).toMatchObject({ prescription_amount: 0, amount_due: fee });
    await prisma.prescription.update({ where: { visitId: visit.id }, data: { billedWithVisit: true } });
    const [legacy] = await prisma.$queryRaw<Array<{ prescription_amount: number; amount_due: number }>>`SELECT prescription_amount, amount_due FROM visit_amounts WHERE visit_id = ${visit.id}::uuid`;
    expect(legacy).toMatchObject({ prescription_amount: 30000, amount_due: fee + 30000 });
  });
});

describe("bán thuốc tại quầy dược", () => {
  it("mua một phần theo FEFO, trừ kho, cấp mã BT, rồi mua nốt phần còn lại; không bán quá số còn lại", async () => {
    const { visit, lineA, lineB, stockA } = await completedVisit();
    const queue = await pharmacy.listPending("");
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ visitId: visit.id, lineCount: 2, remainingLineCount: 2, remainingAmount: 30000 });

    const first = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 4 }], paymentMethod: "CASH" }, doctorId, "sale-1");
    expect(first.saleCode).toMatch(/^BT\d{6}-001$/);
    expect(first).toMatchObject({ status: "ACTIVE", paymentMethod: "CASH", total: 4000 });
    expect(first.lines[0]).toMatchObject({ medicineName: "Thuốc A", quantity: 4, amount: 4000 });
    expect(first.lines[0].allocations[0]).toMatchObject({ lotNumber: "LOT-A", quantityBase: 4 });
    expect(await qty(stockA.id)).toBe(21);
    expect(await prisma.inventoryLedger.count({ where: { type: "XUAT" } })).toBe(1);

    let detail = await pharmacy.getVisitDetail(visit.id);
    expect(detail.lines.find((l) => l.prescriptionLineId === lineA.id)).toMatchObject({ prescribed: 10, sold: 4, remaining: 6 });
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 7 }], paymentMethod: "CASH" }, doctorId, "sale-over")).rejects.toThrow(/còn lại 6/);

    const second = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 6 }, { prescriptionLineId: lineB.id, quantity: 3 }], paymentMethod: "TRANSFER" }, doctorId, "sale-2");
    expect(second.saleCode).toMatch(/-002$/);
    expect(second.total).toBe(6000 + 6000);
    detail = await pharmacy.getVisitDetail(visit.id);
    expect(detail.lines.find((l) => l.prescriptionLineId === lineA.id)?.remaining).toBe(0);
    expect(detail.sales).toHaveLength(2);
    expect((await pharmacy.listPending(""))[0]).toMatchObject({ remainingLineCount: 1, remainingAmount: 14000 });
  });

  it("dược sĩ chọn lô và vị trí thủ công khác FEFO; tổng không khớp hoặc lô sai thì từ chối", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const later = await addStock((await prisma.prescriptionLine.findUniqueOrThrow({ where: { id: lineA.id } })).medicineId, "LOT-LATE", iso(200), 20, "LOC-LATE");
    const preview = await pharmacy.preview(visit.id, [{ prescriptionLineId: lineA.id, quantity: 6 }]);
    expect(preview.lines[0].allocations[0]).toMatchObject({ lotNumber: "LOT-A", quantityBase: 6 }); // mặc định FEFO
    expect(preview.lines[0].availableCandidates.map((candidate) => candidate.stockId).sort()).toEqual([stockA.id, later.id].sort());

    // Chia 2 lô tùy chọn: 2 từ lô sớm, 4 từ lô muộn.
    const manual = [{ prescriptionLineId: lineA.id, stockId: stockA.id, quantity: 2 }, { prescriptionLineId: lineA.id, stockId: later.id, quantity: 4 }];
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 6 }], allocations: [{ ...manual[0], quantity: 1 }, manual[1]], paymentMethod: "CASH" }, doctorId, "sale-m-bad")).rejects.toThrow(/Không đủ tồn kho/);
    expect(await qty(stockA.id)).toBe(25);
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 6 }], allocations: manual, paymentMethod: "CASH" }, doctorId, "sale-m-ok");
    expect(sale.lines[0].allocations.map((a) => [a.lotNumber, a.quantityBase]).sort()).toEqual([["LOT-A", 2], ["LOT-LATE", 4]]);
    expect(await qty(stockA.id)).toBe(23);
    expect(await qty(later.id)).toBe(16);
    // Vượt số lượng bán hoặc lô của thuốc khác thì lỗi.
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 1 }], allocations: [{ prescriptionLineId: lineA.id, stockId: later.id, quantity: 3 }], paymentMethod: "CASH" }, doctorId, "sale-m-over")).rejects.toThrow(/vượt số lượng bán/);
  });

  it("gửi lại cùng khóa idempotency trả phiếu cũ, không xuất kho lần hai", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const input = { visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 5 }], paymentMethod: "CASH" as const };
    const first = await pharmacy.createSale(input, doctorId, "sale-idem");
    const again = await pharmacy.createSale(input, doctorId, "sale-idem");
    expect(again.id).toBe(first.id);
    expect(await qty(stockA.id)).toBe(20);
    expect(await prisma.pharmacySale.count()).toBe(1);
  });

  it("thiếu tồn ở một dòng thì không ghi gì cả", async () => {
    const { visit, lineA, lineB, stockA, stockB } = await completedVisit();
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 5 }, { prescriptionLineId: lineB.id, quantity: 10 }], paymentMethod: "CASH" }, doctorId, "sale-short")).rejects.toThrow(/Không đủ tồn kho.*Thuốc B thiếu 6/);
    expect(await qty(stockA.id)).toBe(25);
    expect(await qty(stockB.id)).toBe(4);
    expect(await prisma.pharmacySale.count()).toBe(0);
    expect(await prisma.inventoryLedger.count({ where: { type: "XUAT" } })).toBe(0);
    const preview = await pharmacy.preview(visit.id, [{ prescriptionLineId: lineB.id, quantity: 10 }]);
    expect(preview).toMatchObject({ fullyAvailable: false });
    expect(preview.lines[0].shortage).toBe(6);
  });

  it("hủy phiếu bán hoàn kho bằng bút toán nhập mới và trả lại số còn lại; không hủy hai lần", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 10 }], paymentMethod: "CASH" }, doctorId, "sale-void");
    expect(await qty(stockA.id)).toBe(15);
    const voided = await pharmacy.voidSale(sale.id, "Bệnh nhân đổi ý", doctorId);
    expect(voided).toMatchObject({ status: "VOID", voidReason: "Bệnh nhân đổi ý" });
    expect(await qty(stockA.id)).toBe(25);
    expect(await prisma.inventoryLedger.count({ where: { type: "XUAT" } })).toBe(1); // bút toán xuất cũ giữ nguyên
    expect(await prisma.inventoryLedger.count({ where: { type: "NHAP", reason: { contains: "Hoàn kho do hủy phiếu bán thuốc" } } })).toBe(1);
    expect((await pharmacy.getVisitDetail(visit.id)).lines.find((l) => l.prescriptionLineId === lineA.id)?.remaining).toBe(10);
    await expect(pharmacy.voidSale(sale.id, "Lần hai", doctorId)).rejects.toThrow(/đã được hủy/);
  });

  it("toa theo quy trình cũ (đã tính tiền cùng phiếu khám) không bán lại ở quầy dược", async () => {
    const { visit, lineA } = await completedVisit();
    await prisma.prescription.update({ where: { visitId: visit.id }, data: { billedWithVisit: true } });
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 1 }], paymentMethod: "CASH" }, doctorId, "sale-legacy")).rejects.toThrow(/quy trình cũ/);
    expect(await pharmacy.listPending("")).toHaveLength(0);
  });

  it("phiếu chưa hoàn thành thì chưa bán được thuốc", async () => {
    const visit = await newVisit();
    const a = await med("Thuốc nháp");
    const line = (await createPrescriptionLine(visit.id, { medicineId: a.id, quantityBase: 1 }, doctorId, prescriptions)).lines[0];
    await addStock(a.id, "LOT-N", iso(90), 5, "LOC-N");
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: line.id, quantity: 1 }], paymentMethod: "CASH" }, doctorId, "sale-draft")).rejects.toThrow(/đã hoàn thành/);
  });
});

describe("báo cáo bán thuốc và thực thu tổng hợp (D50)", () => {
  type Rows = { rows: Array<Record<string, unknown>>; totalRows: number };
  const run = (definition: Record<string, unknown>) => runReport({ id: doctorId }, prisma, { definition, page: 1, pageSize: 50 }) as Promise<Rows>;

  it("đối soát quỹ gộp khoản thu của phiếu khám và tiền thuốc theo hình thức; phiếu bán đã hủy rời báo cáo thực thu", async () => {
    const { visit, lineA, lineB } = await completedVisit();
    await new PrismaPaymentRepository(prisma).collect(visit.id, doctorId, "pay-d50", { method: "CASH" });
    await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 10 }], paymentMethod: "CASH" }, doctorId, "sale-d50-a");
    const saleB = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineB.id, quantity: 4 }], paymentMethod: "TRANSFER" }, doctorId, "sale-d50-b");

    const reconcile = { dataset: "cash_receipts", dateFilter: { field: "paidDate", preset: "today" }, groupBy: ["method", "source"], summaries: [{ field: "amount", fn: "sum" }], orderBy: [{ field: "method", dir: "asc" }] };
    const before = await run(reconcile);
    expect(before.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: "CASH", source: "CASHIER", amount_sum: 50_000 }),
      expect.objectContaining({ method: "CASH", source: "PHARMACY", amount_sum: 10_000 }),
      expect.objectContaining({ method: "TRANSFER", source: "PHARMACY", amount_sum: 8_000 }),
    ]));
    expect(before.totalRows).toBe(3);

    await pharmacy.voidSale(saleB.id, "Bệnh nhân trả lại", doctorId);
    const after = await run(reconcile);
    expect(after.rows.some((row) => row.method === "TRANSFER")).toBe(false);

    const sales = await run({ dataset: "pharmacy_sales", columns: ["saleCode", "status", "method", "total", "lineCount"], orderBy: [{ field: "total", dir: "desc" }] });
    expect(sales.rows).toEqual([
      expect.objectContaining({ status: "ACTIVE", method: "CASH", total: 10_000, lineCount: 1 }),
      expect.objectContaining({ status: "VOID", method: "TRANSFER", total: 8_000, lineCount: 1 }),
    ]);
  });
});

describe("mở lại hoặc hủy phiếu khám khi đã bán thuốc", () => {
  it("bị chặn cho tới khi hủy phiếu bán thuốc", async () => {
    const { visit, lineA } = await completedVisit();
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 2 }], paymentMethod: "CASH" }, doctorId, "sale-block");
    const blocked = await post(reopenRoute, visit.id, `r-${++k}`, { reason: "Sửa toa" });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toMatch(/hủy các phiếu bán thuốc/);
    expect((await post(cancelRoute, visit.id, `x-${++k}`, { reason: "Nhầm" })).status).toBe(409);
    await pharmacy.voidSale(sale.id, "Hủy để sửa", doctorId);
    expect((await post(reopenRoute, visit.id, `r-${++k}`, { reason: "Sửa toa" })).status).toBe(200);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } })).status).toBe("DRAFT");
  });
});

describe("quầy dược: sửa sau code review", () => {
  it("dòng mua ngoài không hiện để bán, không bán được; phiếu chỉ còn thuốc mua ngoài không nằm trong danh sách chờ", async () => {
    const visit = await newVisit();
    const a = await med("Thuốc bán", 1000);
    const x = await med("Thuốc mua ngoài", 5000);
    const lineA = (await createPrescriptionLine(visit.id, { medicineId: a.id, quantityBase: 2 }, doctorId, prescriptions)).lines[0];
    const lineX = (await createPrescriptionLine(visit.id, { medicineId: x.id, quantityBase: 3, externalPurchase: true }, doctorId, prescriptions)).lines.find((line) => line.medicineId === x.id)!;
    await addStock(a.id, "LOT-S", iso(200), 10, `LOC-S${seq}`);
    await addStock(x.id, "LOT-X", iso(200), 10, `LOC-X${seq}`);
    expect((await post(completeRoute, visit.id, `c-${++k}`)).status).toBe(200);

    const detail = await pharmacy.getVisitDetail(visit.id);
    expect(detail.lines.map((line) => line.medicineName)).toEqual(["Thuốc bán"]);
    await expect(pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineX.id, quantity: 3 }], paymentMethod: "CASH" }, doctorId, "sale-ext")).rejects.toThrow(/mua ngoài/);
    await expect(pharmacy.preview(visit.id, [{ prescriptionLineId: lineX.id, quantity: 1 }])).rejects.toThrow(/mua ngoài/);

    await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 2 }], paymentMethod: "CASH" }, doctorId, "sale-ext-ok");
    expect((await pharmacy.listPending("")).some((item) => item.visitId === visit.id)).toBe(false); // chỉ còn dòng mua ngoài
  });

  it("chọn lô không hợp lệ qua route trả lỗi rõ ràng (4xx), không phải 500", async () => {
    const { visit, lineA, stockB } = await completedVisit();
    const response = await previewRoute(new Request("http://localhost/api/pharmacy/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 2 }], allocations: [{ prescriptionLineId: lineA.id, stockId: stockB.id, quantity: 2 }] }) }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect((await response.json()).error.message).toBeTruthy();
  });

  it("gửi lại cùng khóa nhưng khác nội dung thì báo xung đột, không trả phiếu cũ như thể đã ghi nội dung mới", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const input = { visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 3 }], paymentMethod: "CASH" as const };
    const first = await pharmacy.createSale(input, doctorId, "sale-hash");
    expect((await pharmacy.createSale({ ...input, items: [...input.items] }, doctorId, "sale-hash")).id).toBe(first.id); // cùng nội dung: trả phiếu cũ
    await expect(pharmacy.createSale({ ...input, items: [{ prescriptionLineId: lineA.id, quantity: 5 }] }, doctorId, "sale-hash")).rejects.toThrow(/nội dung khác/);
    await expect(pharmacy.createSale({ ...input, paymentMethod: "TRANSFER" }, doctorId, "sale-hash")).rejects.toThrow(/nội dung khác/);
    expect(await qty(stockA.id)).toBe(22);
    expect(await prisma.pharmacySale.count()).toBe(1);
  });

  it("hai quầy bán đồng thời (phiếu bán đầu ngày, cùng lô) đều thành công nhờ tự chạy lại, mã BT không trùng", async () => {
    const one = await completedVisit();
    const two = await completedVisit();
    const [a, b] = await Promise.all([
      pharmacy.createSale({ visitId: one.visit.id, items: [{ prescriptionLineId: one.lineA.id, quantity: 2 }], paymentMethod: "CASH" }, doctorId, "sale-par-1"),
      pharmacy.createSale({ visitId: two.visit.id, items: [{ prescriptionLineId: two.lineA.id, quantity: 2 }], paymentMethod: "CASH" }, doctorId, "sale-par-2"),
    ]);
    expect(new Set([a.saleCode, b.saleCode]).size).toBe(2);
    expect(await prisma.pharmacySale.count()).toBe(2);
  });

  it("lịch sử bán lọc theo ngày của phòng khám; danh sách chờ hiện đúng giờ hoàn thành, không đổi khi toa bị sửa sau đó", async () => {
    const { visit, lineA } = await completedVisit();
    const completion = (await prisma.prescriptionDispenseRequest.findFirstOrThrow({ where: { visitId: visit.id }, orderBy: { createdAt: "desc" } })).createdAt;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await prisma.prescription.update({ where: { visitId: visit.id }, data: { updatedAt: new Date() } }); // vd cấp mã đơn quốc gia sau khi hoàn thành
    const pending = (await pharmacy.listPending("")).find((item) => item.visitId === visit.id)!;
    expect(pending.completedAt).toBe(completion.toISOString());

    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 1 }], paymentMethod: "CASH" }, doctorId, "sale-history");
    const { clinicToday } = await import("@/shared/clinic-date");
    const today = clinicToday();
    const yesterday = new Date(`${today}T00:00:00Z`); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    expect((await pharmacy.listSales({ search: "", date: today })).map((item) => item.saleCode)).toContain(sale.saleCode);
    expect((await pharmacy.listSales({ search: "", date: yesterday.toISOString().slice(0, 10) })).map((item) => item.saleCode)).not.toContain(sale.saleCode);
    const listed = (await pharmacy.listSales({ search: sale.saleCode, date: null }))[0];
    expect(listed).toMatchObject({ saleCode: sale.saleCode, patientCode: sale.patientCode, total: sale.total, lines: [{ medicineName: "Thuốc A", quantity: 1 }] });
  });

  it("hủy phiếu bán hoàn kho qua hàm ghi sổ dùng chung, vẫn hoàn được khi vị trí và thuốc đã ngừng dùng", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 4 }], paymentMethod: "CASH" }, doctorId, "sale-restock");
    expect(await qty(stockA.id)).toBe(21);
    const stock = await prisma.stockByLocation.findUniqueOrThrow({ where: { id: stockA.id } });
    await prisma.location.update({ where: { id: stock.locationId }, data: { active: false } });
    await prisma.medicine.update({ where: { id: stock.medicineId }, data: { active: false } });
    await pharmacy.voidSale(sale.id, "Khách trả lại", doctorId);
    expect(await qty(stockA.id)).toBe(25);
    const restock = await prisma.inventoryLedger.findMany({ where: { type: "NHAP", reason: { contains: sale.saleCode } } });
    expect(restock.map((entry) => entry.qtyDelta)).toEqual([4]);
  });

  it("hủy phiếu bán idempotent: gửi lại cùng khóa và lý do trả kết quả cũ, không hoàn kho lần hai; khác khóa hoặc khác lý do thì báo đã hủy", async () => {
    const { visit, lineA, stockA } = await completedVisit();
    const sale = await pharmacy.createSale({ visitId: visit.id, items: [{ prescriptionLineId: lineA.id, quantity: 3 }], paymentMethod: "CASH" }, doctorId, "sale-void-idem");
    const first = await pharmacy.voidSale(sale.id, "Nhập nhầm", doctorId, "void-key-1");
    const again = await pharmacy.voidSale(sale.id, "Nhập nhầm", doctorId, "void-key-1");
    expect(again).toMatchObject({ id: first.id, status: "VOID" });
    expect(await qty(stockA.id)).toBe(25);
    await expect(pharmacy.voidSale(sale.id, "Lý do khác", doctorId, "void-key-1")).rejects.toThrow(/đã được hủy/);
    await expect(pharmacy.voidSale(sale.id, "Nhập nhầm", doctorId, "void-key-2")).rejects.toThrow(/đã được hủy/);
    await expect(pharmacy.voidSale(sale.id, "Nhập nhầm", doctorId)).rejects.toThrow(/đã được hủy/);
  });
});

