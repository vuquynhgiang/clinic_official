import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, listMedicines, updateMedicine } from "@/server/medicine/application/medicine-service";
import { commitMedicineImport, previewMedicineImport } from "@/server/imports/medicine-import";

const prisma = getPrismaClient();
const repository = new PrismaMedicineRepository(prisma);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "BS", passwordHash: await hashPassword("your-password-12+") } })).id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const base = { name: "Paracetamol 500mg", unitBase: "Hộp" as const, price: 1200, purchasePrice: 1000, conversionUnit: 10, reorderThreshold: 5 };
const make = (extra: Record<string, unknown> = {}) => createMedicine({ ...base, ...extra }, doctorId, repository);

describe("dữ liệu thuốc cho đơn thuốc quốc gia", () => {
  it("lưu số đăng ký chuẩn hóa chữ hoa, hoạt chất, hàm lượng, nhóm kê đơn, đơn vị kê đơn, đường dùng", async () => {
    const medicine = await make({ registrationNumber: " vd-12345-19 ", activeIngredient: "Paracetamol", strength: "500mg", dosageForm: "Viên nén", prescriptionGroup: "c", prescribingUnit: "Viên", administrationRoute: "Uống" });
    expect(medicine).toMatchObject({ registrationNumber: "VD-12345-19", activeIngredient: "Paracetamol", strength: "500mg", dosageForm: "Viên nén", prescriptionGroup: "c", prescribingUnit: "Viên", administrationRoute: "Uống" });
    expect((await make({ name: "Thuốc khác" })).prescriptionGroup).toBe("c"); // mặc định thuốc thường
  });

  it("từ chối số đăng ký sai, nhóm kê đơn lạ, hoạt chất quá dài", async () => {
    await expect(make({ registrationNumber: "VD" })).rejects.toThrow(/Số đăng ký/);
    await expect(make({ registrationNumber: "VD 12345!" })).rejects.toThrow(/Số đăng ký/);
    await expect(make({ prescriptionGroup: "z" })).rejects.toThrow(/Nhóm kê đơn/);
    await expect(make({ activeIngredient: "x".repeat(501) })).rejects.toThrow(/Hoạt chất/);
  });

  it("sửa không gửi các trường này (client cũ) thì giữ nguyên; gửi null hoặc chuỗi trống thì xóa", async () => {
    const medicine = await make({ registrationNumber: "VD-1-19", activeIngredient: "Paracetamol", prescribingUnit: "Viên", prescriptionGroup: "h" });
    const oldClient = await updateMedicine(medicine.id, { ...base, name: "Tên mới" }, doctorId, repository);
    expect(oldClient).toMatchObject({ name: "Tên mới", registrationNumber: "VD-1-19", activeIngredient: "Paracetamol", prescribingUnit: "Viên", prescriptionGroup: "h" });
    const cleared = await updateMedicine(medicine.id, { ...base, registrationNumber: "", activeIngredient: null }, doctorId, repository);
    expect(cleared).toMatchObject({ registrationNumber: null, activeIngredient: null, prescribingUnit: "Viên" });
  });

  it("danh sách đếm thuốc còn thiếu dữ liệu và lọc được; dụng cụ y tế và thuốc ngừng dùng không tính", async () => {
    await make({ name: "A đủ", registrationNumber: "VD-1-19", activeIngredient: "X", prescribingUnit: "Viên" });
    await make({ name: "B thiếu SĐK", activeIngredient: "Y", prescribingUnit: "Viên" });
    await make({ name: "C thiếu hết" });
    await make({ name: "D dụng cụ", medicineType: "Dụng cụ y tế" });
    const stopped = await make({ name: "E ngừng dùng" });
    await prisma.medicine.update({ where: { id: stopped.id }, data: { active: false } });
    const all = await listMedicines({ active: "all" }, repository);
    expect(all.total).toBe(5);
    expect(all.nationalGapCount).toBe(2); // B và C
    const gaps = await listMedicines({ active: "all", nationalGaps: "1" }, repository);
    expect(gaps.items.map((item) => item.name)).toEqual(["B thiếu SĐK", "C thiếu hết", "E ngừng dùng"]); // lọc theo trạng thái đã chọn, thuốc ngừng dùng vẫn hiện khi chọn Tất cả
  });
});

/** Bổ sung dữ liệu đơn thuốc quốc gia cho thuốc đang có bằng "Nhập Excel" (thay chức năng nhập CSV riêng và "Gán mã tạm" đã bỏ). */
describe("cập nhật dữ liệu đơn thuốc quốc gia qua Nhập Excel danh mục thuốc", () => {
  const table = (headers: string[], rows: Array<Array<string | number | null>>) => ({ headers, rows: rows.map((cells, index) => ({ rowNumber: index + 2, cells: Object.fromEntries(headers.map((header, column) => [header, cells[column] ?? null])) })) });

  it("file chỉ có cột nhận ra thuốc + cột quốc gia: khớp theo Mã thuốc, Barcode hoặc Tên; ô trống giữ nguyên; giá và đơn vị không đổi", async () => {
    const a = await make({ barcode: "8930001", name: "Thuốc A", activeIngredient: "Giữ nguyên" });
    const b = await make({ name: "Thuốc B" });
    const c = await make({ name: "Thuốc C" });
    const preview = await previewMedicineImport(prisma, table(
      ["Mã thuốc", "Barcode", "Tên thuốc", "Số đăng ký", "Hoạt chất", "Hàm lượng", "Nhóm kê đơn", "Đơn vị kê đơn", "Đường dùng"],
      [[null, "8930001", null, "vd-1-19", null, "500mg", "Thuốc thường", "Viên", "Uống"], [null, null, "thuốc b", "VN-22-20", "Amoxicillin", null, "Hướng thần và tiền chất", "Viên", null], [c.code, null, null, "VD-3-21", null, null, null, null, null]],
    ) as never);
    expect(preview.rows.map((row) => row.status)).toEqual(["duplicate", "duplicate", "duplicate"]);
    const results = await commitMedicineImport(prisma, doctorId, preview.rows.map((row) => ({ rowNumber: row.rowNumber, action: "overwrite" as const, targetId: row.duplicates![0].id, values: row.values })));
    expect(results.map((result) => result.outcome)).toEqual(["updated", "updated", "updated"]);
    expect(await prisma.medicine.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ registrationNumber: "VD-1-19", activeIngredient: "Giữ nguyên", strength: "500mg", prescriptionGroup: "c", prescribingUnit: "Viên", administrationRoute: "Uống", price: 1200, purchasePrice: 1000, unitBase: "BOX" });
    expect(await prisma.medicine.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ registrationNumber: "VN-22-20", activeIngredient: "Amoxicillin", prescriptionGroup: "h" });
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: c.id } })).registrationNumber).toBe("VD-3-21");
  });

  it("thuốc mới vẫn cần Tên; dòng không nhận ra thuốc báo lỗi; file không có cột nhận ra thuốc bị từ chối", async () => {
    const preview = await previewMedicineImport(prisma, table(["Mã thuốc", "Số đăng ký"], [["T09999", "VD-9-99"], [null, "VD-8-88"]]) as never);
    expect(preview.rows.map((row) => row.errors[0])).toEqual(["Không tìm thấy thuốc theo Mã thuốc/Barcode; thuốc mới cần Tên thuốc.", "Cần Mã thuốc, Barcode hoặc Tên thuốc để nhận ra thuốc."]);
    await expect(previewMedicineImport(prisma, table(["Số đăng ký", "Hoạt chất"], [["VD-1-19", "X"]]) as never)).rejects.toThrow(/ít nhất một cột để nhận ra thuốc/);
  });
});
