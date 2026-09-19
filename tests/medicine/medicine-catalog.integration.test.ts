import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createMedicine, deactivateMedicine, listMedicines, parseMedicineInput, updateMedicine } from "@/server/medicine/application/medicine-service";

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

const valid = { name: "Paracetamol 500mg", unitBase: "viên", description: "Giảm đau hạ sốt", priceVnd: 1200, reorderThreshold: 20 };

describe("Medicine catalog", () => {
  it("tạo thuốc active và ghi audit", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    expect(medicine).toMatchObject({ name: valid.name, unitBase: "viên", priceVnd: 1200, reorderThreshold: 20, active: true });
    await expect(prisma.auditEvent.findFirst({ where: { action: "MEDICINE_CREATED", objectId: medicine.id } })).resolves.toMatchObject({ actorId: doctorId });
  });

  it("từ chối giá hoặc ngưỡng tồn âm trước khi ghi", () => {
    expect(() => parseMedicineInput({ ...valid, priceVnd: -1 })).toThrow("Giá bán không được âm.");
    expect(() => parseMedicineInput({ ...valid, reorderThreshold: -1 })).toThrow("Ngưỡng tồn không được âm.");
  });

  it("tìm kiếm và lọc danh mục có pagination metadata", async () => {
    await createMedicine(valid, doctorId, repository);
    await createMedicine({ ...valid, name: "Amoxicillin 500mg" }, doctorId, repository);
    const result = await listMedicines({ search: "para", active: "active", page: 1, pageSize: 20 }, repository);
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
    expect(result.items[0]?.name).toBe("Paracetamol 500mg");
  });

  it("sửa metadata nhưng giữ id và quan hệ", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    const updated = await updateMedicine(medicine.id, { ...valid, name: "Paracetamol 650mg", priceVnd: 1500 }, doctorId, repository);
    expect(updated.id).toBe(medicine.id);
    expect(updated.name).toBe("Paracetamol 650mg");
    await expect(prisma.medicine.count()).resolves.toBe(1);
  });

  it("ngừng sử dụng không xóa record và lặp lại an toàn", async () => {
    const medicine = await createMedicine(valid, doctorId, repository);
    await expect(deactivateMedicine(medicine.id, doctorId, repository)).resolves.toMatchObject({ id: medicine.id, active: false });
    await expect(deactivateMedicine(medicine.id, doctorId, repository)).resolves.toMatchObject({ id: medicine.id, active: false });
    await expect(listMedicines({ active: "active", page: 1, pageSize: 20 }, repository)).resolves.toMatchObject({ total: 0 });
    await expect(listMedicines({ active: "all", page: 1, pageSize: 20 }, repository)).resolves.toMatchObject({ total: 1 });
  });
});
