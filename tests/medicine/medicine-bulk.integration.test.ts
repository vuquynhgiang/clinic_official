import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { POST as bulkRoute } from "@/app/api/medicines/bulk/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicinesBulk } from "@/server/medicine/application/medicine-bulk-service";
import { listAvailableNationalDrugs, searchNationalDrugs } from "@/server/medicine/application/national-drug-service";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const repository = new PrismaMedicineRepository(prisma);
let actorId = "";
const drugIds: string[] = [];

/**
 * Bảng thuốc chuẩn là bảng dùng chung chỉ đọc với vai trò ứng dụng: ở bộ test database dùng chung (RLS) phải ghi dữ liệu mẫu
 * bằng kết nối quản trị (TENANCY_ADMIN_URL), bộ thường thì ghi bằng Prisma như các bảng khác.
 */
async function asAdmin(sql: string, params: unknown[] = []) {
  if (!process.env.TENANCY_ADMIN_URL) { await prisma.$executeRawUnsafe(sql, ...params); return; }
  const admin = new Client({ connectionString: process.env.TENANCY_ADMIN_URL });
  await admin.connect();
  try { await admin.query(sql, params); } finally { await admin.end(); }
}
async function nationalDrug(n: number, extra: { dosageForm?: string; packaging?: string } = {}) {
  const id = randomUUID();
  await asAdmin(
    `INSERT INTO national_drugs (id, national_code, registration_number, name, active_ingredient, strength, dosage_form, packaging, source_updated_at)
     VALUES ($1::uuid, $2, $3, $4, 'Paracetamol', '500mg', $5, $6, now())`,
    [id, `BULK${n}`, `VD-BULK-${n}`, `Thuốc chuẩn ${n}`, extra.dosageForm ?? "Viên nén", extra.packaging ?? "Hộp 10 vỉ x 10 viên"],
  );
  drugIds.push(id);
  return id;
}
const clearNationalDrugs = () => asAdmin("DELETE FROM national_drugs WHERE national_code LIKE 'BULK%'");
const row = (nationalDrugId: string, n: number, extra: Record<string, unknown> = {}) => ({
  nationalDrugId, name: `Thuốc ${n}`, medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: 100, purchasePrice: 50000, price: 600,
  reorderThreshold: 0, prescriptionGroup: "c", storageCondition: "NORMAL", prescribingUnit: "Viên", registrationNumber: `VD-BULK-${n}`, ...extra,
});

beforeEach(async () => {
  await resetTestDatabase(prisma);
  await clearNationalDrugs();
  drugIds.length = 0;
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  actorId = doctor.id;
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s", isOwner: true, roles: [] });
});
afterAll(async () => { await clearNationalDrugs(); await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Thêm hàng loạt từ danh mục thuốc quốc gia", () => {
  it("tạo cả lô: mã T00001.. lần lượt, liên kết thuốc chuẩn, có quy cách và audit; gửi lại cùng khóa trả kết quả cũ, khác nội dung thì từ chối", async () => {
    const [a, b, c] = [await nationalDrug(1), await nationalDrug(2), await nationalDrug(3)];
    const items = [row(a, 1), row(b, 2), row(c, 3, { barcode: "8939999999999" })];
    const first = await createMedicinesBulk({ items }, actorId, "khoa-bulk-1", repository);
    expect(first.replayed).toBe(false);
    expect(first.items.map((item) => [item.code, item.name, item.nationalDrugId])).toEqual([["T00001", "Thuốc 1", a], ["T00002", "Thuốc 2", b], ["T00003", "Thuốc 3", c]]);
    expect(await prisma.medicineSpecification.count()).toBe(3);
    expect(await prisma.auditEvent.count({ where: { action: "MEDICINE_CREATED" } })).toBe(3);

    const again = await createMedicinesBulk({ items }, actorId, "khoa-bulk-1", repository);
    expect(again.replayed).toBe(true);
    expect(again.items.map((item) => item.code)).toEqual(["T00001", "T00002", "T00003"]);
    expect(await prisma.medicine.count()).toBe(3);
    await expect(createMedicinesBulk({ items: [row(a, 9)] }, actorId, "khoa-bulk-1", repository)).rejects.toThrow(/idempotency/);
  });

  it("giá mua, giá bán không bắt buộc: để trống thì lưu 0", async () => {
    const a = await nationalDrug(1);
    const { items } = await createMedicinesBulk({ items: [row(a, 1, { purchasePrice: null, price: undefined })] }, actorId, "khoa-khong-gia", repository);
    expect(items[0]).toMatchObject({ code: "T00001", purchasePrice: 0, price: 0 });
  });

  it("tất cả hoặc không gì cả: lỗi trả theo từng dòng (giá bán thấp, trùng trong lô, đã có trong danh mục), không ghi dòng nào", async () => {
    const [a, b, c, d] = [await nationalDrug(1), await nationalDrug(2), await nationalDrug(3), await nationalDrug(4)];
    await createMedicinesBulk({ items: [row(d, 4)] }, actorId, "khoa-co-san", repository); // T00001 đã liên kết thuốc chuẩn 4
    const error = await createMedicinesBulk({ items: [
      row(a, 1),
      row(b, 2, { name: "" }),
      row(c, 3, { price: 100 }),
      row(a, 5, { registrationNumber: "VD-KHAC" }),
      row(d, 6, { registrationNumber: "VD-KHAC-2" }),
    ] }, actorId, "khoa-loi", repository).catch((caught) => caught);
    expect(error.message).toBe("4 dòng chưa hợp lệ, chưa lưu thuốc nào.");
    expect(error.details.rows.map((item: { index: number }) => item.index)).toEqual([1, 2, 3, 4]);
    expect(error.details.rows[0].message).toBe("Tên thuốc là bắt buộc.");
    expect(error.details.rows[1].message).toContain("Giá bán không được thấp hơn giá mua");
    expect(error.details.rows[2].message).toBe("Trùng với dòng 1 trong danh sách.");
    expect(error.details.rows[3].message).toContain("Đã có trong danh mục: T00001");
    expect(await prisma.medicine.count()).toBe(1);
  });

  it("tra cứu kèm trạng thái danh mục: thuốc đã liên kết hoặc cùng số đăng ký là 'đã có'; gợi ý quy đổi và đơn vị kê đơn", async () => {
    const a = await nationalDrug(1);
    await nationalDrug(2);
    await nationalDrug(3, { dosageForm: "Dung dịch tiêm", packaging: "Hộp 10 ống x 2ml" });
    await createMedicinesBulk({ items: [row(a, 1)] }, actorId, "khoa-tra-cuu", repository);
    await prisma.medicine.create({ data: { name: "Tự khai", unitBase: "BOX", price: 1, conversionUnit: 1, registrationNumber: "VD-BULK-2" } });
    const found = await searchNationalDrugs(prisma, "Thuốc chuẩn", "2026-11-29", 20, { withCatalog: true });
    const byName = Object.fromEntries(found.map((drug) => [drug.name, drug]));
    expect(byName["Thuốc chuẩn 1"].inCatalog).toEqual({ code: "T00001", name: "Thuốc 1" });
    expect(byName["Thuốc chuẩn 2"].inCatalog?.name).toBe("Tự khai");
    expect(byName["Thuốc chuẩn 3"]).toMatchObject({ inCatalog: null, medicineType: "Thuốc tiêm", suggestion: { unitBase: "Hộp", conversionUnit: 10, prescribingUnit: "Ống" } });
    expect(byName["Thuốc chuẩn 1"].suggestion).toEqual({ unitBase: "Hộp", conversionUnit: 100, prescribingUnit: "Viên" });
  });

  it("danh sách để chọn: chỉ thuốc phòng khám CHƯA có (chưa liên kết, không trùng số đăng ký), lọc theo tên/hoạt chất/SĐK, phân trang đếm đúng", async () => {
    const ids = [];
    for (let n = 1; n <= 5; n++) ids.push(await nationalDrug(n));
    await createMedicinesBulk({ items: [row(ids[0], 1)] }, actorId, "khoa-danh-sach", repository); // đã liên kết thuốc chuẩn 1
    await prisma.medicine.create({ data: { name: "Tự khai", unitBase: "BOX", price: 1, conversionUnit: 1, registrationNumber: "VD-BULK-2" } }); // trùng SĐK thuốc chuẩn 2
    const names = (page: { items: Array<{ name: string }> }) => page.items.map((item) => item.name).filter((name) => name.startsWith("Thuốc chuẩn"));
    const all = await listAvailableNationalDrugs(prisma, { search: "Thuốc chuẩn", page: 1, pageSize: 20, today: "2026-11-29" });
    expect(names(all)).toEqual(["Thuốc chuẩn 3", "Thuốc chuẩn 4", "Thuốc chuẩn 5"]);
    expect(all.total).toBe(3);
    const second = await listAvailableNationalDrugs(prisma, { search: "Thuốc chuẩn", page: 2, pageSize: 2, today: "2026-11-29" });
    expect([second.total, names(second)]).toEqual([3, ["Thuốc chuẩn 5"]]);
    expect(names(await listAvailableNationalDrugs(prisma, { search: "vd-bulk-4", page: 1, pageSize: 20, today: "2026-11-29" }))).toEqual(["Thuốc chuẩn 4"]);
    expect((await listAvailableNationalDrugs(prisma, { search: "50%_", page: 1, pageSize: 20, today: "2026-11-29" })).total).toBe(0); // ký tự đặc biệt không thành wildcard
  });

  it("route: bắt buộc Idempotency-Key; tạo mới trả 201, gửi lại trả 200", async () => {
    const a = await nationalDrug(1);
    const call = (key: string | null) => bulkRoute(new Request("http://localhost/api/medicines/bulk", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify({ items: [row(a, 1)] }) }));
    expect((await call(null)).status).toBe(400);
    const created = await call("khoa-route-1");
    expect(created.status).toBe(201);
    expect((await created.json()).items[0].code).toBe("T00001");
    expect((await call("khoa-route-1")).status).toBe(200);
  });
});
