import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, createMedicineSpecification, deactivateMedicine, listMedicines, listMedicineSpecifications, lookupMedicineBarcode, parseMedicineInput, updateMedicine } from "@/server/medicine/application/medicine-service";
import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
import { defaultMedicineColumns, parseMedicineColumnOrder, reorderMedicineColumns } from "@/app/(clinic)/inventory/medicine-table-columns";

const prisma = getPrismaClient();
const repository = new PrismaMedicineRepository(prisma);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
});

afterAll(async () => {
  await resetTestDatabase(prisma);
  await disconnectPrisma();
});

const valid = { barcode: "893000000001", name: "Paracetamol 500mg", unitBase: "Hộp" as const, description: "Giảm đau hạ sốt", price: 1200, purchasePrice: 1000, conversionUnit: 10, reorderThreshold: 20 };

describe("Medicine catalog", () => {
  it("tạo thuốc active và ghi audit", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    expect(medicine).toMatchObject({ barcode: valid.barcode, name: valid.name, unitBase: "Hộp", price: 1200, purchasePrice: 1000, conversionUnit: 10, reorderThreshold: 20, active: true });
    await expect(prisma.auditEvent.findFirst({ where: { action: "MEDICINE_CREATED", objectId: medicine.id } })).resolves.toMatchObject({ actorId: doctorId });
    await expect(prisma.medicineSpecification.count({ where: { medicineId: medicine.id } })).resolves.toBe(1);
  });

  it("version hóa quy cách và tra cứu barcode đang hiệu lực", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    await expect(lookupMedicineBarcode(valid.barcode, repository)).resolves.toMatchObject({ medicine: { id: medicine.id }, specification: { barcode: valid.barcode, conversionUnit: 10 } });
    await updateMedicine(medicine.id, { ...valid, barcode: "893000000009", unitBase: "Cái", conversionUnit: 1 }, doctorId, repository);
    await expect(lookupMedicineBarcode(valid.barcode, repository)).resolves.toBeNull();
    await expect(lookupMedicineBarcode("893000000009", repository)).resolves.toMatchObject({ medicine: { id: medicine.id }, specification: { unitBase: "Cái" } });
    const specifications = await listMedicineSpecifications(medicine.id, repository);
    expect(specifications).toHaveLength(2);
    expect(specifications.some((specification) => specification.effectiveTo !== null)).toBe(true);
  });

  it("từ chối barcode đang hiệu lực trên thuốc khác", async () => {
    await createMedicine(valid, doctorId, repository);
    await expect(createMedicine({ ...valid, name: "Thuốc trùng barcode" }, doctorId, repository)).rejects.toMatchObject({ code: "P2002" });
  });

  it("từ chối khoảng hiệu lực quy cách bị chồng lấn", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    await expect(createMedicineSpecification(medicine.id, { barcode: "893000000010", unitBase: "Hộp", conversionUnit: 10, effectiveFrom: new Date() }, doctorId, repository)).rejects.toThrow("chồng lấn");
  });

  it("từ chối tạo quy cách cho thuốc inactive", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    await deactivateMedicine(medicine.id, doctorId, repository);
    await expect(createMedicineSpecification(medicine.id, { barcode: "893000000011", unitBase: "Hộp", conversionUnit: 10, effectiveFrom: new Date() }, doctorId, repository)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("từ chối barcode đang hiệu lực khi thêm quy cách cho thuốc khác", async () => {
    const first = await createMedicine(valid, doctorId, repository);
    const second = await createMedicine({ ...valid, barcode: "893000000012", name: "Amoxicillin 500mg" }, doctorId, repository);
    await expect(createMedicineSpecification(second.id, { barcode: valid.barcode, unitBase: "Hộp", conversionUnit: 10, effectiveFrom: new Date() }, doctorId, repository)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(prisma.medicineSpecification.count({ where: { medicineId: second.id } })).resolves.toBe(1);
    expect(first.id).not.toBe(second.id);
  });

  it("từ chối giá hoặc ngưỡng tồn âm trước khi ghi", () => {
    expect(parseMedicineInput({ ...valid, barcode: "   " }).barcode).toBeNull();
    expect(() => parseMedicineInput({ ...valid, barcode: "x".repeat(101) })).toThrow("Mã thuốc tối đa 100 ký tự.");
    expect(() => parseMedicineInput({ ...valid, price: -1 })).toThrow("Giá bán không được âm.");
    expect(() => parseMedicineInput({ ...valid, reorderThreshold: -1 })).toThrow("Ngưỡng tồn không được âm.");
  });

  it("tính giá bán mặc định và giữ thứ tự cột hợp lệ", () => {
    expect(calculateDefaultSalePrice(10000, 1)).toBe(12000);
    expect(calculateDefaultSalePrice(100000, 10)).toBe(12000);
    const reordered = reorderMedicineColumns(defaultMedicineColumns, "purchase", "name");
    expect(reordered[0]).toBe("barcode");
    expect(reordered[1]).toBe("purchase");
    expect(parseMedicineColumnOrder(JSON.stringify(reordered))).toEqual(reordered);
    expect(parseMedicineColumnOrder("broken-json")).toEqual(defaultMedicineColumns);
  });

  it("giới hạn enum đơn vị và khóa quy đổi của Cái", () => {
    expect(() => parseMedicineInput({ ...valid, unitBase: "viên" })).toThrow();
    expect(() => parseMedicineInput({ ...valid, unitBase: "Cái", conversionUnit: 10 })).toThrow("Đơn vị cơ sở Cái phải có đơn vị quy đổi bằng 1.");
  });

  it("tìm kiếm và lọc danh mục có pagination metadata", async () => {
    await createMedicine(valid, doctorId, repository);
    await createMedicine({ ...valid, barcode: "893000000002", name: "Amoxicillin 500mg" }, doctorId, repository);
    const result = await listMedicines({ search: "para", active: "active", page: 1, pageSize: 20 }, repository);
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
    expect(result.items[0]?.name).toBe("Paracetamol 500mg");
  });

  it("sửa metadata nhưng giữ id và quan hệ", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    const updated = await updateMedicine(medicine.id, { ...valid, barcode: null, name: "Paracetamol 650mg", price: 1500 }, doctorId, repository);
    expect(updated.id).toBe(medicine.id);
    expect(updated.name).toBe("Paracetamol 650mg");
    await expect(prisma.medicine.count()).resolves.toBe(1);
  });

  it("ngừng sử dụng không xóa record và lặp lại an toàn", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    await expect(deactivateMedicine(medicine.id, doctorId, repository)).resolves.toMatchObject({ id: medicine.id, active: false });
    await expect(deactivateMedicine(medicine.id, doctorId, repository)).resolves.toMatchObject({ id: medicine.id, active: false });
    await expect(listMedicines({ active: "active", page: 1, pageSize: 20 }, repository)).resolves.toMatchObject({ total: 0, totalPages: 1 });
    await expect(listMedicines({ active: "all", page: 1, pageSize: 20 }, repository)).resolves.toMatchObject({ total: 1 });
  });

  it("nhận các đơn vị cơ sở mở rộng (vd Chai, Vỉ), từ chối đơn vị ngoài danh sách và giữ quy tắc Cái quy đổi bằng 1", async () => {
    const bottle = await createMedicine({ ...valid, barcode: "893000000101", unitBase: "Chai", conversionUnit: 30 }, doctorId, repository);
    expect(bottle).toMatchObject({ unitBase: "Chai", conversionUnit: 30 });
    expect((await prisma.medicine.findUniqueOrThrow({ where: { id: bottle.id } })).unitBase).toBe("BOTTLE");
    expect(() => parseMedicineInput({ ...valid, unitBase: "Thùng" })).toThrow();
    expect(() => parseMedicineInput({ ...valid, unitBase: "Cái", conversionUnit: 5 })).toThrow("Đơn vị cơ sở Cái phải có đơn vị quy đổi");
  });
});
