import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, deactivateMedicine, listMedicines, parseMedicineInput, updateMedicine } from "@/server/medicine/application/medicine-service";
import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
import { defaultMedicineColumns, parseMedicineColumnOrder, reorderMedicineColumns } from "@/app/inventory/medicine-table-columns";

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

const valid = { barcode: "893000000001", name: "Paracetamol 500mg", unitBase: "Hộp" as const, description: "Giảm đau hạ sốt", priceVnd: 1200, purchasePriceVnd: 1000, conversionUnit: 10, reorderThreshold: 20 };

describe("Medicine catalog", () => {
  it("tạo thuốc active và ghi audit", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    expect(medicine).toMatchObject({ barcode: valid.barcode, name: valid.name, unitBase: "Hộp", priceVnd: 1200, purchasePriceVnd: 1000, conversionUnit: 10, reorderThreshold: 20, active: true });
    await expect(prisma.auditEvent.findFirst({ where: { action: "MEDICINE_CREATED", objectId: medicine.id } })).resolves.toMatchObject({ actorId: doctorId });
  });

  it("từ chối giá hoặc ngưỡng tồn âm trước khi ghi", () => {
    expect(parseMedicineInput({ ...valid, barcode: "   " }).barcode).toBeNull();
    expect(() => parseMedicineInput({ ...valid, barcode: "x".repeat(101) })).toThrow("Mã thuốc tối đa 100 ký tự.");
    expect(() => parseMedicineInput({ ...valid, priceVnd: -1 })).toThrow("Giá bán không được âm.");
    expect(() => parseMedicineInput({ ...valid, reorderThreshold: -1 })).toThrow("Ngưỡng tồn không được âm.");
  });

  it("tính giá bán mặc định và giữ thứ tự cột hợp lệ", () => {
    expect(calculateDefaultSalePrice(10000)).toBe(12000);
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
    const updated = await updateMedicine(medicine.id, { ...valid, barcode: null, name: "Paracetamol 650mg", priceVnd: 1500 }, doctorId, repository);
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
});
