import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, listMedicines, updateMedicine } from "@/server/medicine/application/medicine-service";
import { commitMedicineImport, previewMedicineImport } from "@/server/imports/medicine-import";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const repository = new PrismaMedicineRepository(prisma);
let actorId = "";
const base = { medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: 10, price: 1000, purchasePrice: 5000, reorderThreshold: 0 };

beforeEach(async () => {
  await resetTestDatabase(prisma);
  actorId = (await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } })).id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Mã thuốc nội bộ T00001 (tách khỏi barcode)", () => {
  it("tự cấp tăng dần cho mọi đường tạo (service và ghi thẳng database); barcode là trường riêng, không bắt buộc", async () => {
    const a = await createMedicine({ ...base, name: "A", barcode: "8930000000001" }, actorId, repository);
    const b = await createMedicine({ ...base, name: "B" }, actorId, repository);
    const c = await prisma.medicine.create({ data: { name: "C", unitBase: "PIECE", price: 1, conversionUnit: 1 } });
    expect([a.code, b.code, c.code]).toEqual(["T00001", "T00002", "T00003"]);
    expect(a.barcode).toBe("8930000000001");
    expect(b.barcode).toBeNull();
  });

  it("không sửa được mã: sửa thuốc bỏ qua mã gửi lên; sửa thẳng database bị trigger chặn", async () => {
    const a = await createMedicine({ ...base, name: "A" }, actorId, repository);
    const updated = await updateMedicine(a.id, { ...base, name: "A mới", code: "X-KHAC" }, actorId, repository);
    expect(updated).toMatchObject({ name: "A mới", code: "T00001" });
    await expect(prisma.medicine.update({ where: { id: a.id }, data: { code: "T09999" } })).rejects.toThrow();
  });

  it("giữ mã có sẵn (vd từ AppSheet), viết hoa; bộ đếm bỏ qua mã đã bị chiếm; trùng mã thì báo lỗi", async () => {
    const kept = await createMedicine({ ...base, name: "Cũ", code: " t00002 " }, actorId, repository);
    expect(kept.code).toBe("T00002");
    const first = await createMedicine({ ...base, name: "Mới 1" }, actorId, repository);
    const second = await createMedicine({ ...base, name: "Mới 2" }, actorId, repository);
    expect([first.code, second.code]).toEqual(["T00001", "T00003"]);
    await expect(createMedicine({ ...base, name: "Trùng", code: "T00003" }, actorId, repository)).rejects.toThrow(/T00003 đã tồn tại/);
    await expect(createMedicine({ ...base, name: "Sai", code: "mã có dấu" }, actorId, repository)).rejects.toThrow(/Mã thuốc chỉ gồm/);
  });

  it("tìm theo tên, đầu mã thuốc hoặc đúng barcode", async () => {
    await createMedicine({ ...base, name: "Paracetamol", barcode: "8931111111111" }, actorId, repository);
    await createMedicine({ ...base, name: "Amoxicillin" }, actorId, repository);
    const names = async (search: string) => (await listMedicines({ search, active: "all" }, repository)).items.map((item) => item.name);
    expect(await names("t00002")).toEqual(["Amoxicillin"]);
    expect(await names("8931111111111")).toEqual(["Paracetamol"]);
    expect(await names("amoxi")).toEqual(["Amoxicillin"]);
  });

  it("nhập Excel: cột Mã thuốc giữ mã cũ, trống thì tự cấp; trùng mã với thuốc đang có thì hiện là dòng trùng", async () => {
    await createMedicine({ ...base, name: "Đã có" }, actorId, repository); // T00001
    const table = {
      headers: ["Mã thuốc", "Tên thuốc", "Đơn vị", "Giá bán", "Giá mua", "Barcode"],
      rows: [
        { rowNumber: 2, cells: { "Mã thuốc": "AS-001", "Tên thuốc": "Từ AppSheet", "Đơn vị": "Hộp", "Giá bán": 1000, "Giá mua": 900, "Barcode": "8932222222222" } },
        { rowNumber: 3, cells: { "Mã thuốc": "", "Tên thuốc": "Không mã", "Đơn vị": "Hộp", "Giá bán": 1000, "Giá mua": 900, "Barcode": "" } },
        { rowNumber: 4, cells: { "Mã thuốc": "t00001", "Tên thuốc": "Tên khác", "Đơn vị": "Hộp", "Giá bán": 1000, "Giá mua": 900, "Barcode": "" } },
      ],
    };
    const preview = await previewMedicineImport(prisma, table as never);
    expect(preview.rows.map((row) => row.status)).toEqual(["ok", "ok", "duplicate"]);
    const results = await commitMedicineImport(prisma, actorId, preview.rows.filter((row) => row.status === "ok").map((row) => ({ rowNumber: row.rowNumber, action: "create" as const, values: row.values })));
    expect(results.map((result) => result.outcome)).toEqual(["created", "created"]);
    const codes = await prisma.medicine.findMany({ where: { id: { in: results.map((result) => result.id!) } }, select: { name: true, code: true, barcode: true }, orderBy: { name: "asc" } });
    expect(codes).toEqual([{ name: "Không mã", code: "T00002", barcode: null }, { name: "Từ AppSheet", code: "AS-001", barcode: "8932222222222" }]);
  });
});
