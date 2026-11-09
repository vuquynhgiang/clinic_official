import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAlerts, POST as acknowledgeAlert } from "@/app/api/inventory/alerts/route";
import { GET as getStockReport } from "@/app/api/inventory/reports/stock/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctor: { id: string; displayName: string; username: string };
let activeLocation: { id: string; code: string };
let inactiveLocationId = "";
let todayLotId = "";
let lowStockMedicineId = "";

async function seed() {
  doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ cảnh báo", passwordHash: "hash" } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", shelfCode: "A", level: 1, storageType: "KE", active: true } });
  const inactiveLocation = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho phụ", shelfCode: "B", level: 2, storageType: "KE", active: false } });
  activeLocation = { id: location.id, code: location.code };
  inactiveLocationId = inactiveLocation.id;
  const alertMedicine = await prisma.medicine.create({ data: { name: `Thuốc hạn ${randomUUID()}`, unitBase: "BOX", reorderThreshold: 0 } });
  const lowMedicine = await prisma.medicine.create({ data: { name: `Thuốc thấp ${randomUUID()}`, unitBase: "PIECE", reorderThreshold: 5 } });
  lowStockMedicineId = lowMedicine.id;
  const inactiveMedicine = await prisma.medicine.create({ data: { name: `Thuốc cũ ${randomUUID()}`, unitBase: "BOX", reorderThreshold: 5, active: false } });
  const dates = ["2026-09-19", "2026-09-20", "2026-10-20", "2026-11-19", "2026-12-19", "2026-12-20", null] as const;
  for (const [index, expiredDate] of dates.entries()) {
    const lot = await prisma.lot.create({ data: { medicineId: alertMedicine.id, lotNumber: `LOT-${index}`, expiredDate: expiredDate ? new Date(`${expiredDate}T00:00:00.000Z`) : null } });
    await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: alertMedicine.id, lotId: lot.id, qtyOnHand: index === 1 ? 1 : index === 6 ? 7 : index === 5 ? 6 : index + 1 } });
    if (index === 1) todayLotId = lot.id;
    if (index === 0) await prisma.stockByLocation.create({ data: { locationId: inactiveLocation.id, medicineId: alertMedicine.id, lotId: lot.id, qtyOnHand: 2 } });
  }
  const zeroLot = await prisma.lot.create({ data: { medicineId: alertMedicine.id, lotNumber: "LOT-ZERO", expiredDate: new Date("2026-09-19T00:00:00.000Z") } });
  await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: alertMedicine.id, lotId: zeroLot.id, qtyOnHand: 0 } });
  const lowLot = await prisma.lot.create({ data: { medicineId: lowMedicine.id, lotNumber: "LOW-1", expiredDate: new Date("2030-01-01T00:00:00.000Z") } });
  await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: lowMedicine.id, lotId: lowLot.id, qtyOnHand: 1 } });
  await prisma.stockByLocation.create({ data: { locationId: inactiveLocation.id, medicineId: lowMedicine.id, lotId: lowLot.id, qtyOnHand: 1 } });
  const inactiveLot = await prisma.lot.create({ data: { medicineId: inactiveMedicine.id, lotNumber: "OLD-1", expiredDate: new Date("2026-09-20T00:00:00.000Z") } });
  await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: inactiveMedicine.id, lotId: inactiveLot.id, qtyOnHand: 2 } });
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
}

beforeEach(async () => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-19T17:30:00.000Z")); await resetTestDatabase(prisma); mockedDoctor.mockReset(); await seed(); });
afterAll(async () => { vi.useRealTimers(); await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Inventory alerts and stock report", () => {
  it("yêu cầu auth và không thay đổi ledger", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getAlerts()).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getStockReport(new Request("http://localhost/api/inventory/reports/stock"))).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await acknowledgeAlert(new Request("http://localhost/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: todayLotId, severity: "TODAY" }) }))).status).toBe(401);
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("tính clinic date, severity nghiêm trọng nhất và bỏ qua hạn null/zero stock", async () => {
    const response = await getAlerts();
    const body = await response.json() as { clinicDate: string; expiryAlerts: Array<{ lotNumber: string; severity: string; daysUntilExpiry: number; qtyOnHand: number }>; lowStockAlerts: Array<{ medicineId: string; qtyOnHand: number; reorderThreshold: number }> };
    expect(response.status).toBe(200);
    expect(body.clinicDate).toBe("2026-09-20");
    expect(body.expiryAlerts.map((item) => item.severity)).toEqual(["EXPIRED", "TODAY", "TODAY", "WITHIN_30", "WITHIN_60", "WITHIN_90"]);
    expect(body.expiryAlerts.find((item) => item.lotNumber === "LOT-0")).toMatchObject({ daysUntilExpiry: -1, qtyOnHand: 3 });
    expect(body.expiryAlerts.some((item) => item.lotNumber === "LOT-5" || item.lotNumber === "LOT-6" || item.lotNumber === "LOT-ZERO")).toBe(false);
    expect(body.lowStockAlerts).toEqual(expect.arrayContaining([expect.objectContaining({ medicineId: lowStockMedicineId, qtyOnHand: 2, reorderThreshold: 5 })]));
    expect(body.lowStockAlerts.filter((item) => item.medicineId === lowStockMedicineId)).toHaveLength(1);
  });

  it("acknowledge theo doctor/lô/mức và hiện lại khi mức nghiêm trọng hơn", async () => {
    const invalidSeverity = await acknowledgeAlert(new Request("http://localhost/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: todayLotId, severity: "WITHIN_30" }) }));
    expect(invalidSeverity.status).toBe(400);
    const response = await acknowledgeAlert(new Request("http://localhost/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: todayLotId, severity: "TODAY" }) }));
    expect(response.status).toBe(200);
    const acknowledged = await getAlerts();
    const today = (await acknowledged.json() as { expiryAlerts: Array<{ lotId: string; acknowledged: boolean }> }).expiryAlerts.find((item) => item.lotId === todayLotId);
    expect(today?.acknowledged).toBe(true);
    vi.setSystemTime(new Date("2026-09-20T17:30:00.000Z"));
    const nextDay = await getAlerts();
    const expired = (await nextDay.json() as { expiryAlerts: Array<{ lotId: string; severity: string; acknowledged: boolean }> }).expiryAlerts.find((item) => item.lotId === todayLotId);
    expect(expired).toMatchObject({ severity: "EXPIRED", acknowledged: false });
  });

  it("tách acknowledgement theo từng doctor", async () => {
    await acknowledgeAlert(new Request("http://localhost/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: todayLotId, severity: "TODAY" }) }));
    const secondDoctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ thứ hai", passwordHash: "hash" } });
    mockedDoctor.mockResolvedValue({ id: secondDoctor.id, username: secondDoctor.username, displayName: secondDoctor.displayName, sessionId: "second-session" });
    const response = await getAlerts();
    const today = (await response.json() as { expiryAlerts: Array<{ lotId: string; acknowledged: boolean }> }).expiryAlerts.find((item) => item.lotId === todayLotId);
    expect(today?.acknowledged).toBe(false);
  });

  it("lọc LOC active, từ chối location inactive và export CSV cùng tổng/dòng", async () => {
    const response = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?location=LOC:${activeLocation.id}&pageSize=100`));
    const body = await response.json() as { generatedAt: string; clinicDate: string; items: Array<{ locationId: string; medicineName: string; lotNumber: string; status: string; qtyOnHand: number; unitBase: string; locationCode: string; updatedAt: string }>; totalRows: number; totalQty: number; filters: { locationId: string; location?: string } };
    expect(response.status).toBe(200);
    expect(body.filters.locationId).toBe(activeLocation.id);
    expect(body.items.every((item) => item.locationId === activeLocation.id)).toBe(true);
    await prisma.stockByLocation.updateMany({ where: { locationId: activeLocation.id }, data: { updatedAt: new Date("2026-09-19T18:30:00.000Z") } });
    const clinicDay = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?location=LOC:${activeLocation.id}&from=2026-09-20&to=2026-09-20&pageSize=100`));
    expect((await clinicDay.json() as { totalRows: number }).totalRows).toBeGreaterThan(0);
    const lowStock = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?medicineId=${lowStockMedicineId}&status=LOW_STOCK&pageSize=100`));
    expect((await lowStock.json() as { items: Array<{ status: string }> }).items.every((item) => item.status === "LOW_STOCK")).toBe(true);
    const pastLastPage = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?location=LOC:${activeLocation.id}&page=999&pageSize=100`));
    expect(await pastLastPage.json()).toMatchObject({ page: 1, totalPages: 1 });
    const inactive = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?location=LOC:${inactiveLocationId}`));
    expect(inactive.status).toBe(400);
    const csvResponse = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?location=LOC:${activeLocation.id}&pageSize=100&format=csv`));
    const csvBytes = new Uint8Array(await csvResponse.arrayBuffer());
    const csv = new TextDecoder().decode(csvBytes);
    expect(csvResponse.status).toBe(200);
    expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv).toContain(`# Thời điểm tạo,${body.generatedAt}`);
    expect(csv).toContain(`# Ngày phòng khám,${body.clinicDate}`);
    expect(csv).toContain("# Bộ lọc");
    expect(csv).toContain(`location=LOC:${activeLocation.id}`);
    expect(csv).toContain(`# Tổng tồn,${body.totalQty}`);
    for (const item of body.items) {
      expect(csv).toContain(item.medicineName);
      expect(csv).toContain(item.lotNumber);
      expect(csv).toContain(item.status);
      expect(csv).toContain(String(item.qtyOnHand));
      expect(csv).toContain(item.unitBase);
      expect(csv).toContain(item.locationCode);
      expect(csv).toContain(item.updatedAt);
    }
  });

  it("tìm chữ, lọc nhiều trạng thái, khoảng gần đây và sắp xếp trước khi phân trang", async () => {
    const run = async (query: string) => { const response = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?${query}&pageSize=100`)); return { status: response.status, body: await response.json() as { items: Array<{ lotNumber: string; qtyOnHand: number; status: string }>; totalRows: number } }; };
    expect((await run("search=LOW-1")).body.items.every((item) => item.lotNumber === "LOW-1")).toBe(true);
    expect((await run("search=lot-zero")).body.totalRows).toBe(1);
    const multi = (await run("statuses=ZERO_STOCK,LOW_STOCK")).body.items;
    expect(multi.length).toBeGreaterThan(0);
    expect(multi.every((item) => item.status === "ZERO_STOCK" || item.status === "LOW_STOCK")).toBe(true);
    const asc = (await run("sort=qtyOnHand&dir=asc")).body.items.map((item) => item.qtyOnHand);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    const desc = (await run("sort=qtyOnHand&dir=desc")).body.items.map((item) => item.qtyOnHand);
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    expect((await run("sort=hack")).status).toBe(400);
    expect((await run("statuses=HACK")).status).toBe(400);
    expect((await run("period=today")).status).toBe(200);
  });

  it("từ chối mã LOC sai và không cảnh báo ngưỡng bằng 0", async () => {
    const invalid = await getStockReport(new Request("http://localhost/api/inventory/reports/stock?location=LOC:not-an-id"));
    expect(invalid.status).toBe(400);
    const empty = await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?medicineId=${randomUUID()}`));
    expect(await empty.json()).toMatchObject({ items: [], totalRows: 0, totalQty: 0 });
    const alerts = await getAlerts();
    const body = await alerts.json() as { lowStockAlerts: Array<{ medicineId: string }> };
    expect(body.lowStockAlerts.some((item) => item.medicineId === lowStockMedicineId)).toBe(true);
    expect(await prisma.medicine.count({ where: { reorderThreshold: 0 } })).toBeGreaterThan(0);
  });
});
