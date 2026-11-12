import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REPORT_TEMPLATES } from "@/app/(clinic)/reports/report-templates";
import { GET as getDatasets } from "@/app/api/reports/datasets/route";
import { POST as runRoute } from "@/app/api/reports/run/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { setPermissionResolver } from "@/server/reports/application/permissions";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
type Row = Record<string, string | number | null>;
type Body = { rows: Row[]; totals: Record<string, number | null> | null; totalRows: number; chart: { points: Array<{ label: string | number | null; value: number | null }> } | null; error?: { code: string } };
const run = async (definition: unknown) => {
  const response = await runRoute(new Request("http://localhost/api/reports/run", { method: "POST", body: JSON.stringify({ definition, page: 1, pageSize: 100 }) }));
  return { status: response.status, body: await response.json() as Body };
};
const template = (key: string) => REPORT_TEMPLATES.find((item) => item.key === key)!.definition;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

beforeEach(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-19T17:30:00.000Z")); // 20/09/2026 giờ phòng khám
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ An", passwordHash: "h" } });
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s" });
  // Tỉnh/thành là dữ liệu tham chiếu dùng chung, không bị reset: dùng mã riêng của test và dọn sau.
  await prisma.province.deleteMany({ where: { code: { startsWith: "TST-" } } });
  const hcm = await prisma.province.create({ data: { code: "TST-A", name: "Tỉnh Thử A" } });
  const hn = await prisma.province.create({ data: { code: "TST-B", name: "Tỉnh Thử B" } });
  const mkPatient = (code: string, fullName: string, extra: Record<string, unknown>) => prisma.patient.create({ data: { patientCode: code, fullName, ...extra } as never });
  const a = await mkPatient("BN-1", "Nguyễn Văn A", { gender: "MALE", birthDate: day("1990-09-21"), phoneRaw: "0901", provinceId: hcm.id });
  const b = await mkPatient("BN-2", "Trần Thị B", { gender: "FEMALE", birthYear: 2000, provinceId: hcm.id });
  const c = await mkPatient("BN-3", "Lê C", { gender: "UNKNOWN", provinceId: hn.id, active: false });
  await mkPatient("BN-4", "Phạm D", {});
  const mkVisit = async (code: string, patientId: string, visitDate: string, status: "DRAFT" | "CONFIRMED" | "CANCELLED", fee: number, rx: number, revisit?: string) => {
    const visit = await prisma.visit.create({ data: { visitCode: code, patientId, visitDate: day(visitDate), status, serviceFee: fee, revisitDate: revisit ? day(revisit) : null, createdBy: doctor.id } });
    await prisma.prescription.create({ data: { visitId: visit.id, status: status === "CONFIRMED" ? "CONFIRMED" : "DRAFT", totalAmount: rx, billedWithVisit: true } as never });
  };
  await mkVisit("PK-1", a.id, "2026-09-10", "CONFIRMED", 100_000, 50_000, "2026-09-25");
  await mkVisit("PK-2", a.id, "2026-09-15", "CONFIRMED", 100_000, 0);
  await mkVisit("PK-3", b.id, "2026-09-15", "CONFIRMED", 200_000, 30_000);
  await mkVisit("PK-4", b.id, "2026-09-16", "DRAFT", 999_000, 1_000);
  await mkVisit("PK-5", c.id, "2026-09-16", "CANCELLED", 888_000, 0);
  await mkVisit("PK-6", c.id, "2026-07-01", "CONFIRMED", 400_000, 0); // ngoài 30 ngày và ngoài tháng này
});
afterAll(async () => { vi.useRealTimers(); setPermissionResolver(null); await resetTestDatabase(prisma); await prisma.province.deleteMany({ where: { code: { startsWith: "TST-" } } }); await disconnectPrisma(); });

describe("dataset bệnh nhân", () => {
  it("tính tuổi, số lượt khám và lần khám gần nhất chỉ trên phiếu hoàn thành", async () => {
    const { status, body } = await run({ dataset: "patients", columns: ["patientCode", "gender", "age", "provinceName", "visitCount", "lastVisitDate", "active"], orderBy: [{ field: "patientCode", dir: "asc" }] });
    expect(status).toBe(200);
    const by = new Map(body.rows.map((row) => [row.patientCode, row]));
    expect(by.get("BN-1")).toMatchObject({ gender: "MALE", age: 35, provinceName: "Tỉnh Thử A", visitCount: 2, lastVisitDate: "2026-09-15", active: "Có" }); // sinh 21/09/1990, chưa sinh nhật năm nay
    expect(by.get("BN-2")).toMatchObject({ age: 26, visitCount: 1 }); // chỉ có năm sinh
    expect(by.get("BN-3")).toMatchObject({ visitCount: 1, lastVisitDate: "2026-07-01", active: "Không" }); // phiếu đã hủy không tính
    expect(by.get("BN-4")).toMatchObject({ age: null, visitCount: 0, lastVisitDate: null, provinceName: null });
  });

  it("mẫu hệ thống: bệnh nhân theo tỉnh và bệnh nhân mới", async () => {
    const byProvince = await run(template("patients-by-province"));
    expect(byProvince.status).toBe(200);
    expect(byProvince.body.rows[0]).toMatchObject({ provinceName: "Tỉnh Thử A", count: 2 });
    expect(byProvince.body.chart?.points.length).toBe(3);
    const fresh = await run(template("patients-new-30d"));
    expect(fresh.status).toBe(200);
    expect(fresh.body.totalRows).toBe(4); // hồ sơ vừa tạo trong test
  });
});

describe("dataset phiếu khám", () => {
  it("tổng tiền = phí dịch vụ + tiền toa; doanh thu chỉ tính phiếu hoàn thành khi lọc trạng thái", async () => {
    const all = await run({ dataset: "visits", columns: ["visitCode", "status", "serviceFee", "prescriptionAmount", "totalAmount", "patientName", "doctorName"], orderBy: [{ field: "visitCode", dir: "asc" }] });
    expect(all.body.totalRows).toBe(6);
    expect(all.body.rows[0]).toMatchObject({ visitCode: "PK-1", status: "CONFIRMED", serviceFee: 100_000, prescriptionAmount: 50_000, totalAmount: 150_000, patientName: "Nguyễn Văn A", doctorName: "Bác sĩ An" });
    const revenue = await run({ dataset: "visits", groupBy: ["status"], summaries: [{ field: "totalAmount", fn: "sum" }], orderBy: [{ field: "status", dir: "asc" }] });
    const sums = Object.fromEntries(revenue.body.rows.map((row) => [row.status, row.totalAmount_sum]));
    expect(sums).toEqual({ CANCELLED: 888_000, CONFIRMED: 150_000 + 100_000 + 230_000 + 400_000, DRAFT: 1_000_000 });
  });

  it("mẫu hệ thống: lượt khám theo ngày, doanh thu theo người lập, lịch tái khám", async () => {
    const byDay = await run(template("visits-by-day"));
    expect(byDay.status).toBe(200);
    expect(byDay.body.rows.map((row) => [row.visitDate, row.count, row.totalAmount_sum])).toEqual([["2026-09-10", 1, 150_000], ["2026-09-15", 2, 330_000]]);
    const byDoctor = await run(template("revenue-by-doctor"));
    expect(byDoctor.body.rows).toEqual([expect.objectContaining({ doctorName: "Bác sĩ An", serviceFee_sum: 400_000, prescriptionAmount_sum: 80_000, totalAmount_sum: 480_000 })]);
    const revisits = await run(template("revisits-upcoming"));
    expect(revisits.body.rows.map((row) => row.patientCode)).toEqual(["BN-1"]);
  });
});

describe("quyền dữ liệu lâm sàng", () => {
  it("thiếu dataset.clinical thì không thấy trong catalog và không chạy được", async () => {
    setPermissionResolver((_actor, permission) => permission !== "dataset.clinical");
    const keys = (await (await getDatasets()).json() as { datasets: Array<{ key: string }> }).datasets.map((item) => item.key);
    expect(keys).toContain("stock_by_location");
    expect(keys).not.toContain("patients");
    expect(keys).not.toContain("visits");
    expect((await run({ dataset: "patients", columns: ["fullName"] })).status).toBe(403);
    setPermissionResolver(null);
  });
});
