import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getDatasets } from "@/app/api/reports/datasets/route";
import { POST as runRoute } from "@/app/api/reports/run/route";
import { GET as valuesRoute } from "@/app/api/reports/values/route";
import { GET as getStockReport } from "@/app/api/inventory/reports/stock/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resolveDatePreset } from "@/server/reports/domain/date-presets";
import { REPORT_TEMPLATES } from "@/app/(clinic)/reports/report-templates";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);

type Row = Record<string, string | number | null>;
type RunBody = { rows: Row[]; totals: Record<string, number | null> | null; totalRows: number; totalPages: number; page: number; description: string; error?: { code: string; message: string } };
const run = async (definition: unknown, page = 1, pageSize = 100) => {
  const response = await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ definition, page, pageSize }) }));
  return { status: response.status, body: await response.json() as RunBody };
};
const STOCK_COLUMNS = ["medicineName", "lotNumber", "locationCode", "status", "qtyOnHand", "daysUntilExpiry", "expiryDate"];
const stockDef = (extra: Record<string, unknown> = {}) => ({ dataset: "stock_by_location", columns: STOCK_COLUMNS, ...extra });
const key = (row: Record<string, unknown>) => `${row.medicineName}|${row.lotNumber}|${row.locationCode}`;

async function seed() {
  const doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ báo cáo", passwordHash: "hash" } });
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
  const active = await prisma.location.create({ data: { code: "KE-A-T1", warehouse: "Kho chính", shelfCode: "A", level: 1, storageType: "KE", active: true } });
  const other = await prisma.location.create({ data: { code: "KE-A-T2", warehouse: "Kho chính", shelfCode: "A", level: 2, storageType: "KE", active: true } });
  const inactive = await prisma.location.create({ data: { code: "KE-B-T1", warehouse: "Kho phụ", shelfCode: "B", level: 1, storageType: "KE", active: false } });
  const medA = await prisma.medicine.create({ data: { name: "Amoxicillin 500mg", unitBase: "BOX", reorderThreshold: 0 } });
  const medLow = await prisma.medicine.create({ data: { name: "Paracetamol 500mg", unitBase: "PIECE", reorderThreshold: 5 } });
  const medOld = await prisma.medicine.create({ data: { name: "Thuốc cũ", unitBase: "BOX", reorderThreshold: 5, active: false } });
  const day = (offset: number) => { const date = new Date("2026-09-20T00:00:00.000Z"); date.setUTCDate(date.getUTCDate() + offset); return date; };
  const lots: Array<[string, string, Date | null, number, string]> = [
    ["LOT-PAST", medA.id, day(-5), 3, active.id], ["LOT-TODAY", medA.id, day(0), 1, active.id], ["LOT-10", medA.id, day(10), 4, active.id],
    ["LOT-60", medA.id, day(60), 6, other.id], ["LOT-100", medA.id, day(100), 8, active.id], ["LOT-NULL", medA.id, null, 7, other.id],
  ];
  for (const [lotNumber, medicineId, expiredDate, qty, locationId] of lots) {
    const lot = await prisma.lot.create({ data: { medicineId, lotNumber, expiredDate } });
    await prisma.stockByLocation.create({ data: { locationId, medicineId, lotId: lot.id, qtyOnHand: qty } });
  }
  const zero = await prisma.lot.create({ data: { medicineId: medA.id, lotNumber: "LOT-ZERO", expiredDate: day(200) } });
  await prisma.stockByLocation.create({ data: { locationId: active.id, medicineId: medA.id, lotId: zero.id, qtyOnHand: 0 } });
  const low = await prisma.lot.create({ data: { medicineId: medLow.id, lotNumber: "LOW-1", expiredDate: day(400) } });
  await prisma.stockByLocation.create({ data: { locationId: active.id, medicineId: medLow.id, lotId: low.id, qtyOnHand: 2 } });
  await prisma.stockByLocation.create({ data: { locationId: inactive.id, medicineId: medLow.id, lotId: low.id, qtyOnHand: 1 } });
  const old = await prisma.lot.create({ data: { medicineId: medOld.id, lotNumber: "OLD-1", expiredDate: day(300) } });
  await prisma.stockByLocation.create({ data: { locationId: active.id, medicineId: medOld.id, lotId: old.id, qtyOnHand: 2 } });
}

beforeEach(async () => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-19T17:30:00.000Z")); await resetTestDatabase(prisma); mockedDoctor.mockReset(); await seed(); });
afterAll(async () => { vi.useRealTimers(); await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("engine báo cáo: tồn theo vị trí", () => {
  it("cho kết quả y hệt báo cáo tồn hiện tại (trạng thái, số ngày, số lượng) cho mọi trạng thái", async () => {
    const oldResponse = await getStockReport(new Request("http://localhost/api/inventory/reports/stock?pageSize=100"));
    const oldBody = await oldResponse.json() as { items: Array<{ medicineName: string; lotNumber: string; locationCode: string; status: string; qtyOnHand: number; daysUntilExpiry: number | null; expiryDate: string | null }>; totalRows: number; totalQty: number };
    expect(oldBody.items.length).toBeGreaterThan(8);
    const { status, body } = await run(stockDef());
    expect(status).toBe(200);
    expect(body.totalRows).toBe(oldBody.totalRows);
    const next = new Map(body.rows.map((row) => [key(row), row]));
    for (const item of oldBody.items) {
      const row = next.get(key(item))!;
      expect(row, key(item)).toBeDefined();
      expect({ status: row.status, qty: row.qtyOnHand, days: row.daysUntilExpiry, expiry: row.expiryDate }).toEqual({ status: item.status, qty: item.qtyOnHand, days: item.daysUntilExpiry, expiry: item.expiryDate?.slice(0, 10) ?? null });
    }
    expect(new Set(oldBody.items.map((item) => item.status)).size).toBeGreaterThanOrEqual(5);
    for (const state of ["ACTIVE", "LOW_STOCK", "EXPIRING", "EXPIRED", "ZERO_STOCK", "INACTIVE"]) {
      const old = await (await getStockReport(new Request(`http://localhost/api/inventory/reports/stock?status=${state}&pageSize=100`))).json() as { items: Array<{ medicineName: string; lotNumber: string; locationCode: string }> };
      const fresh = await run(stockDef({ filters: { match: "all", rules: [{ field: "status", op: "is", value: state }] } }));
      expect(fresh.body.rows.map(key).sort(), state).toEqual(old.items.map(key).sort());
    }
    const total = await run(stockDef({ summaries: [{ field: "qtyOnHand", fn: "sum" }] }));
    expect(total.body.totals?.qtyOnHand_sum).toBe(oldBody.totalQty);
  });

  it("lọc chữ, enum nhiều giá trị, khoảng số, khớp bất kỳ và mốc ngày theo múi giờ phòng khám", async () => {
    const contains = await run(stockDef({ filters: { match: "all", rules: [{ field: "medicineName", op: "contains", value: "amox" }] } }));
    expect(contains.body.rows.every((row) => String(row.medicineName).startsWith("Amoxicillin"))).toBe(true);
    expect((await run(stockDef({ filters: { match: "all", rules: [{ field: "lotNumber", op: "starts_with", value: "lot-" }, { field: "lotNumber", op: "not_contains", value: "ZERO" }] } }))).body.rows.some((row) => row.lotNumber === "LOT-ZERO")).toBe(false);
    const inStatus = await run(stockDef({ filters: { match: "all", rules: [{ field: "status", op: "in", value: ["EXPIRED", "ZERO_STOCK"] }] } }));
    expect(inStatus.body.rows.map((row) => row.status).sort()).toEqual(["EXPIRED", "ZERO_STOCK"]);
    const between = await run(stockDef({ filters: { match: "all", rules: [{ field: "qtyOnHand", op: "between", value: [4, 7] }] } }));
    expect(between.body.rows.every((row) => Number(row.qtyOnHand) >= 4 && Number(row.qtyOnHand) <= 7)).toBe(true);
    const any = await run(stockDef({ filters: { match: "any", rules: [{ field: "lotNumber", op: "is", value: "LOT-PAST" }, { field: "lotNumber", op: "is", value: "LOW-1" }] } }));
    expect(any.body.rows.map((row) => row.lotNumber).sort()).toEqual(["LOT-PAST", "LOW-1", "LOW-1"]);
    // Dữ liệu vừa tạo (giờ giả lập 00:30 ngày 20/9 theo giờ phòng khám) nằm trong "Hôm nay", không nằm trong "Hôm qua".
    expect((await run(stockDef({ dateFilter: { field: "updatedAt", preset: "today" } }))).body.totalRows).toBeGreaterThan(0);
    expect((await run(stockDef({ dateFilter: { field: "updatedAt", preset: "yesterday" } }))).body.totalRows).toBe(0);
    expect((await run(stockDef({ dateFilter: { field: "expiryDate", from: "2026-09-20", to: "2026-09-30" } }))).body.rows.map((row) => row.lotNumber).sort()).toEqual(["LOT-10", "LOT-TODAY"]);
  });

  it("nhóm + tổng hợp, tổng cuối bảng, sắp xếp và phân trang trên toàn bộ kết quả", async () => {
    const grouped = await run({ dataset: "stock_by_location", groupBy: ["locationCode"], summaries: [{ field: "qtyOnHand", fn: "sum" }, { field: "qtyOnHand", fn: "max" }], orderBy: [{ field: "qtyOnHand_sum", dir: "desc" }] });
    expect(grouped.status).toBe(200);
    expect(grouped.body.rows.map((row) => row.locationCode)).toEqual(["KE-A-T1", "KE-A-T2", "KE-B-T1"]);
    const t1 = grouped.body.rows[0];
    expect(t1.qtyOnHand_sum).toBe(3 + 1 + 4 + 8 + 0 + 2 + 2);
    expect(t1.qtyOnHand_max).toBe(8);
    expect(t1.count).toBe(7);
    expect(grouped.body.description).toContain("Nhóm theo Vị trí");
    const sorted = await run(stockDef({ orderBy: [{ field: "qtyOnHand", dir: "asc" }] }), 1, 3);
    expect(sorted.body.rows.length).toBe(3);
    expect(sorted.body.totalPages).toBeGreaterThan(1);
    const all = await run(stockDef({ orderBy: [{ field: "qtyOnHand", dir: "asc" }] }));
    expect(all.body.rows.map((row) => row.qtyOnHand)).toEqual(all.body.rows.map((row) => Number(row.qtyOnHand)).sort((a, b) => a - b));
    expect(sorted.body.rows.map(key)).toEqual(all.body.rows.slice(0, 3).map(key));
    expect((await run(stockDef(), 999, 5)).body.page).toBeGreaterThan(1);
  });

  it("từ chối định nghĩa sai và không ghi dữ liệu", async () => {
    const ledgerBefore = await prisma.inventoryLedger.count();
    const bad = async (definition: unknown) => (await run(definition)).status;
    expect(await bad({ dataset: "khong_co", columns: ["x"] })).toBe(404);
    expect(await bad(stockDef({ columns: ["hack\"; DROP TABLE lots; --"] }))).toBe(400);
    expect(await bad(stockDef({ columns: [] }))).toBe(400);
    expect(await bad(stockDef({ filters: { match: "all", rules: [{ field: "qtyOnHand", op: "contains", value: "1" }] } }))).toBe(400);
    expect(await bad(stockDef({ filters: { match: "all", rules: [{ field: "status", op: "is", value: "HACK" }] } }))).toBe(400);
    expect(await bad(stockDef({ filters: { match: "all", rules: [{ field: "qtyOnHand", op: "between", value: [5, 1] }] } }))).toBe(400);
    expect(await bad(stockDef({ summaries: [{ field: "medicineName", fn: "sum" }] }))).toBe(400);
    expect(await bad({ dataset: "stock_by_location", groupBy: ["qtyOnHand"] })).toBe(400);
    expect(await bad(stockDef({ dateFilter: { field: "qtyOnHand", preset: "today" } }))).toBe(400);
    expect(await bad(stockDef({ dateFilter: { field: "updatedAt", preset: "today", from: "2026-09-01" } }))).toBe(400);
    expect(await bad(stockDef({ orderBy: [{ field: "id", dir: "asc" }] }))).toBe(400);
    expect(await prisma.inventoryLedger.count()).toBe(ledgerBefore);
    // Giá trị chứa ký tự đặc biệt chỉ là dữ liệu, không phải SQL; ký tự LIKE được thoát.
    const injection = await run(stockDef({ filters: { match: "all", rules: [{ field: "medicineName", op: "contains", value: "%'; DROP TABLE lots; --" }] } }));
    expect(injection.status).toBe(200);
    expect(injection.body.totalRows).toBe(0);
    expect(await prisma.lot.count()).toBeGreaterThan(0);
  });

  it("catalog, danh sách giá trị và yêu cầu đăng nhập", async () => {
    const catalog = await (await getDatasets()).json() as { datasets: Array<{ key: string; fields: Array<{ key: string }>; base?: unknown }> };
    expect(catalog.datasets[0].key).toBe("stock_by_location");
    expect(catalog.datasets[0].base).toBeUndefined();
    const values = await (await valuesRoute(new Request("http://localhost/api/reports/values?dataset=stock_by_location&field=lotNumber&q=lot-1"))).json() as { values: string[] };
    expect(values.values).toEqual(["LOT-10", "LOT-100"]);
    expect((await valuesRoute(new Request("http://localhost/api/reports/values?dataset=stock_by_location&field=qtyOnHand"))).status).toBe(400);
    mockedDoctor.mockResolvedValue(null);
    expect((await getDatasets()).status).toBe(401);
    expect((await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: "{}" }))).status).toBe(401);
  });
});

describe("dataset sổ kho, phiếu kho và xuất CSV", () => {
  it("sổ kho: nhóm theo loại bút toán, tổng thay đổi, lọc đảo ngược", async () => {
    const stock = await prisma.stockByLocation.findFirstOrThrow({ orderBy: { id: "asc" } });
    const entry = (type: "NHAP" | "XUAT", qtyDelta: number, isReversal = false, reason: string | null = null) => prisma.inventoryLedger.create({ data: { type, locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, qtyDelta, idempotencyKey: randomUUID(), requestHash: "a".repeat(64), performedBy: "Bác sĩ báo cáo", isReversal, reason } });
    await entry("NHAP", 10); await entry("NHAP", 5); await entry("XUAT", -3); await entry("NHAP", 2, false, "=HYPERLINK(\"x\")");
    const grouped = await run({ dataset: "inventory_ledger", groupBy: ["type"], summaries: [{ field: "qtyDelta", fn: "sum" }], orderBy: [{ field: "type", dir: "asc" }] });
    expect(grouped.status).toBe(200);
    expect(grouped.body.rows).toEqual([{ type: "NHAP", count: 3, qtyDelta_sum: 17 }, { type: "XUAT", count: 1, qtyDelta_sum: -3 }]);
    expect((await run({ dataset: "inventory_ledger", columns: ["type"], filters: { match: "all", rules: [{ field: "isReversal", op: "is", value: "Có" }] } })).body.totalRows).toBe(0);
    const withReason = await run({ dataset: "inventory_ledger", columns: ["type", "qtyDelta", "reason"], filters: { match: "all", rules: [{ field: "reason", op: "contains", value: "hyperlink" }, { field: "isReversal", op: "is", value: "Không" }] } });
    expect(withReason.body.rows).toEqual([{ type: "NHAP", qtyDelta: 2, reason: "=HYPERLINK(\"x\")" }]);
    expect((await run({ dataset: "inventory_ledger", columns: ["type"], dateFilter: { field: "performedAt", preset: "today" } })).body.totalRows).toBe(4);
  });

  it("phiếu kho: gộp nhập/kiểm kê theo loại với số dòng và tổng số lượng", async () => {
    const stock = await prisma.stockByLocation.findFirstOrThrow({ include: { lot: true }, orderBy: { id: "asc" } });
    const receipt = await prisma.inventoryReceipt.create({ data: { receiptCode: "PN200926-001", status: "CONFIRMED", lines: { create: [{ medicineId: stock.medicineId, lotNumber: "N1", expiredDate: new Date("2027-01-01T00:00:00.000Z"), quantity: 6, purchasePrice: 100, allocations: { create: [{ locationId: stock.locationId, quantity: 6 }] } }, { medicineId: stock.medicineId, lotNumber: "N2", expiredDate: new Date("2027-01-01T00:00:00.000Z"), quantity: 4, purchasePrice: 100, allocations: { create: [{ locationId: stock.locationId, quantity: 4 }] } }] } } });
    await prisma.inventoryCountDocument.create({ data: { countCode: "KK200926-001", reason: "Kiểm kê quý", createIdempotencyKey: randomUUID(), createRequestHash: "b".repeat(64), lines: { create: [{ locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, expectedQty: 3, actualQty: 5 }] } } });
    const grouped = await run({ dataset: "inventory_documents", groupBy: ["kind"], summaries: [{ field: "totalQty", fn: "sum" }, { field: "lineCount", fn: "sum" }], orderBy: [{ field: "kind", dir: "asc" }] });
    expect(grouped.body.rows).toEqual([{ kind: "KIEM_KE", count: 1, totalQty_sum: 5, lineCount_sum: 1 }, { kind: "NHAP", count: 1, totalQty_sum: 10, lineCount_sum: 2 }]);
    const confirmed = await run({ dataset: "inventory_documents", columns: ["code", "documentDate", "status"], filters: { match: "all", rules: [{ field: "status", op: "is", value: "CONFIRMED" }] } });
    expect(confirmed.body.rows).toEqual([{ code: receipt.receiptCode, documentDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), status: "CONFIRMED" }]);
  });

  it("xuất CSV: nhãn tiếng Việt, điều kiện lọc ở đầu file, chống chèn công thức, tôn trọng giới hạn", async () => {
    const stock = await prisma.stockByLocation.findFirstOrThrow({ orderBy: { id: "asc" } });
    await prisma.inventoryLedger.create({ data: { type: "NHAP", locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, qtyDelta: 1, idempotencyKey: randomUUID(), requestHash: "a".repeat(64), performedBy: "x", reason: "=HYPERLINK(\"x\")" } });
    const response = await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ format: "csv", definition: { dataset: "inventory_ledger", columns: ["type", "qtyDelta", "reason"], filters: { match: "all", rules: [{ field: "type", op: "is", value: "NHAP" }] } } }) }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("thclinic-inventory_ledger-");
    const csv = await response.text();
    expect(csv).toContain("# Bộ lọc,Lọc (khớp tất cả): Loại bút toán là NHAP");
    expect(csv).toContain("Loại bút toán,Số lượng thay đổi,Lý do");
    expect(csv).toContain('Nhập,1,"\'=HYPERLINK(""x"")"');
    const stockCsv = await (await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ format: "csv", definition: stockDef({ filters: { match: "all", rules: [{ field: "status", op: "is", value: "EXPIRING" }] } }) }) }))).text();
    expect(stockCsv).toContain("Sắp hết hạn");
    expect((await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ format: "csv", definition: { dataset: "inventory_ledger", columns: [] } }) }))).status).toBe(400);
  });
});

describe("mốc ngày", () => {
  it("tính theo ngày phòng khám, tuần bắt đầu thứ Hai", () => {
    const today = "2026-11-09"; // Thứ Hai
    expect(resolveDatePreset("this_week", today)).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(resolveDatePreset("last_week", today)).toEqual({ from: "2026-11-02", to: "2026-11-08" });
    expect(resolveDatePreset("last_month", today)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(resolveDatePreset("last_month", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(resolveDatePreset("this_quarter", today)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(resolveDatePreset("last_quarter", "2026-02-10")).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(resolveDatePreset("last_30_days", today)).toEqual({ from: "2026-10-11", to: "2026-11-09" });
    expect(resolveDatePreset("next_7_days", today)).toEqual({ from: "2026-11-09", to: "2026-11-15" });
  });
});

describe("mẫu báo cáo hệ thống thay cảnh báo hạn dùng và tồn thấp", () => {
  const template = (templateKey: string) => REPORT_TEMPLATES.find((item) => item.key === templateKey)!.definition;

  it("mẫu Hạn dùng chỉ lấy lô còn tồn hết hạn trong 90 ngày tới hoặc đã quá hạn, hạn gần nhất trước", async () => {
    const { status, body } = await run(template("stock-expiring"));
    expect(status).toBe(200);
    expect(body.rows.map((row) => row.lotNumber)).toEqual(["LOT-PAST", "LOT-TODAY", "LOT-10", "LOT-60"]);
  });

  it("mẫu Tồn thấp lấy thuốc đang dùng có tổng tồn dưới ngưỡng, thiếu nhiều nhất trước", async () => {
    const { status, body } = await run(template("stock-low"));
    expect(status).toBe(200);
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({ medicineName: "Paracetamol 500mg", totalQty: 3, reorderThreshold: 5, shortage: 2 });
  });
});
