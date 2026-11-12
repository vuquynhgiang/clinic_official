import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, listMedicines, updateMedicine } from "@/server/medicine/application/medicine-service";
import { assignTemporaryRegistrationNumbers, importMedicineNationalDataCsv } from "@/server/medicine/application/medicine-national-import";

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

describe("nhập hàng loạt dữ liệu đơn thuốc quốc gia từ CSV", () => {
  it("khớp theo mã vạch rồi tên, cập nhật các ô có dữ liệu, ô trống giữ nguyên, đọc nhóm kê đơn bằng chữ", async () => {
    const a = await make({ barcode: "8930001", name: "Thuốc A", activeIngredient: "Giữ nguyên" });
    const b = await make({ name: "Thuốc B" });
    const csv = "Mã vạch;Tên thuốc;Số đăng ký;Hoạt chất;Hàm lượng;Nhóm kê đơn;Đơn vị kê đơn;Đường dùng\n8930001;;vd-1-19;;500mg;Thường;Viên;Uống\n;thuốc b;VN-22-20;Amoxicillin;;Hướng thần;Viên;\n";
    const result = await importMedicineNationalDataCsv(prisma, csv, doctorId);
    expect(result).toMatchObject({ rows: 2, updated: 2, unchanged: 0, notFound: [], errors: [] });
    expect(await prisma.medicine.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ registrationNumber: "VD-1-19", activeIngredient: "Giữ nguyên", strength: "500mg", prescriptionGroup: "c", prescribingUnit: "Viên", administrationRoute: "Uống" });
    expect(await prisma.medicine.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ registrationNumber: "VN-22-20", activeIngredient: "Amoxicillin", prescriptionGroup: "h" });
    expect((await importMedicineNationalDataCsv(prisma, csv, doctorId))).toMatchObject({ updated: 0, unchanged: 2 }); // nhập lại không đổi gì
    expect(await prisma.auditEvent.count({ where: { action: "MEDICINE_NATIONAL_DATA_IMPORTED" } })).toBe(1);
  });

  it("báo dòng không tìm thấy thuốc, số đăng ký sai, nhóm kê đơn lạ; dòng lỗi không làm hỏng dòng đúng", async () => {
    await make({ barcode: "1", name: "Thuốc A" });
    await make({ barcode: "2", name: "Thuốc B" });
    await make({ barcode: "3", name: "Thuốc C" });
    const csv = "Mã vạch,Số đăng ký,Nhóm kê đơn\n1,VD-1-19,c\n2,!!,c\n3,VD-3-19,xyz\n999,VD-9-19,c\n";
    const result = await importMedicineNationalDataCsv(prisma, csv, doctorId);
    expect(result.updated).toBe(1);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.join(" ")).toMatch(/Dòng 3.*số đăng ký/);
    expect(result.errors.join(" ")).toMatch(/Dòng 4.*nhóm kê đơn/);
    expect(result.notFound).toEqual(["Dòng 5: 999"]);
    expect((await prisma.medicine.findFirstOrThrow({ where: { barcode: "1" } })).registrationNumber).toBe("VD-1-19");
    expect((await prisma.medicine.findFirstOrThrow({ where: { barcode: "3" } })).registrationNumber).toBeNull();
  });

  it("từ chối file thiếu cột tìm thuốc hoặc không có cột dữ liệu", async () => {
    await expect(importMedicineNationalDataCsv(prisma, "Số đăng ký\nVD-1-19\n", doctorId)).rejects.toThrow(/Mã vạch hoặc Tên thuốc/);
    await expect(importMedicineNationalDataCsv(prisma, "Tên thuốc,Ghi chú\nA,x\n", doctorId)).rejects.toThrow(/cột dữ liệu/);
    await expect(importMedicineNationalDataCsv(prisma, "Tên thuốc\n", doctorId)).rejects.toThrow(/dòng dữ liệu/);
  });

  it("gán mã đăng ký tạm cho thuốc chưa có SĐK, giữ nguyên SĐK thật, vẫn tính là thiếu dữ liệu và chạy lại không đổi", async () => {
    const real = await make({ name: "Thuốc có SĐK", registrationNumber: "VD-1-19", activeIngredient: "X", prescribingUnit: "Viên" });
    const missing = await make({ name: "Thuốc chưa SĐK", activeIngredient: "Y", prescribingUnit: "Viên" });
    const device = await make({ name: "Bơm tiêm", medicineType: "Dụng cụ y tế" });

    expect(await assignTemporaryRegistrationNumbers(prisma, doctorId)).toEqual({ assigned: 1 });
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: real.id } })).registrationNumber).toBe("VD-1-19");
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: device.id } })).registrationNumber).toBeNull();
    const temp = (await prisma.medicine.findUniqueOrThrow({ where: { id: missing.id } })).registrationNumber!;
    expect(temp).toMatch(/^TAM-[0-9A-F]{8}$/);
    expect(await assignTemporaryRegistrationNumbers(prisma, doctorId)).toEqual({ assigned: 0 });
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: missing.id } })).registrationNumber).toBe(temp);

    const gaps = await listMedicines({ active: "all", nationalGaps: "1" }, repository);
    expect(gaps.items.map((item) => item.name)).toEqual(["Thuốc chưa SĐK"]);
  });
});
