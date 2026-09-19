import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lookupBarcode } from "@/app/api/medicines/lookup/route";
import { GET as listSpecifications, POST as createSpecification } from "@/app/api/medicines/specifications/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/domain/password";
import { resetTestDatabase } from "../inventory/test-database";
import { createMedicine } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const repository = new PrismaMedicineRepository(prisma);
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});

afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Medicine specification API", () => {
  it("chặn request lookup khi chưa đăng nhập", async () => {
    mockedDoctor.mockResolvedValue(null);
    const response = await lookupBarcode(new Request("http://localhost/api/medicines/lookup?barcode=893000000001"));
    expect(response.status).toBe(401);
  });

  it("lookup và list specification trả đúng HTTP contract", async () => {
    const medicine = await createMedicine({ barcode: "893000000001", name: "Paracetamol", unitBase: "Hộp", description: null, priceVnd: 1200, purchasePriceVnd: 1000, conversionUnit: 10, reorderThreshold: 20 }, doctorId, repository);
    const lookup = await lookupBarcode(new Request("http://localhost/api/medicines/lookup?barcode=893000000001"));
    expect(lookup.status).toBe(200);
    await expect(lookup.json()).resolves.toMatchObject({ medicine: { id: medicine.id }, specification: { barcode: "893000000001" } });
    const list = await listSpecifications(new Request(`http://localhost/api/medicines/specifications?medicineId=${medicine.id}`));
    expect(list.status).toBe(200);
    await expect(list.json()).resolves.toMatchObject({ items: [{ medicineId: medicine.id }] });
  });

  it("trả conflict khi POST tạo version chồng lấn", async () => {
    const medicine = await createMedicine({ barcode: "893000000002", name: "Amoxicillin", unitBase: "Hộp", description: null, priceVnd: 1200, purchasePriceVnd: 1000, conversionUnit: 10, reorderThreshold: 20 }, doctorId, repository);
    const response = await createSpecification(new Request("http://localhost/api/medicines/specifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, barcode: "893000000003", unitBase: "Hộp", conversionUnit: 10, effectiveFrom: new Date().toISOString() }) }));
    expect(response.status).toBe(409);
  });
});
