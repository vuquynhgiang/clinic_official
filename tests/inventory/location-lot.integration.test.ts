import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "./test-database";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { createLot, initializeLocations } from "@/server/inventory/application/location-lot-service";

const prisma = getPrismaClient();
const repository = new PrismaLocationLotRepository(prisma);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Location and lot management", () => {
  it("khởi tạo đúng 4 tầng và retry không tạo trùng", async () => {
    await expect(initializeLocations(doctorId, repository)).resolves.toHaveLength(4);
    await expect(initializeLocations(doctorId, repository)).resolves.toHaveLength(4);
    await expect(prisma.location.count()).resolves.toBe(4);
    await expect(prisma.location.findMany({ orderBy: { level: "asc" } })).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ code: "KHO-01-KE-A-T01", level: 1 }), expect.objectContaining({ code: "KHO-01-KE-A-T04", level: 4 })]));
  });

  it("tạo lô hợp lệ và chặn lô của thuốc inactive", async () => {
    const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "BOX", active: true } });
    const future = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    await expect(createLot({ medicineId: medicine.id, lotNumber: "LOT-001", expiredDate: future }, doctorId, repository)).resolves.toMatchObject({ lotNumber: "LOT-001" });
    await prisma.medicine.update({ where: { id: medicine.id }, data: { active: false } });
    await expect(createLot({ medicineId: medicine.id, lotNumber: "LOT-002", expiredDate: future }, doctorId, repository)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("không cho disable vị trí đang có tồn", async () => {
    await initializeLocations(doctorId, repository);
    const location = await prisma.location.findFirstOrThrow();
    const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE" } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-001", expiredDate: new Date(Date.now() + 86400000) } });
    await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: 1 } });
    await expect(repository.disableLocation(location.id, doctorId)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
