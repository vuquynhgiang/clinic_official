import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/inventory/ledger/route";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

const prisma = getPrismaClient();

type Seed = {
  locationId: string;
  medicineId: string;
  otherMedicineId: string;
  lotId: string;
};

async function seedReferences(): Promise<Seed> {
  const [medicine, otherMedicine, location] = await Promise.all([
    prisma.medicine.create({
      data: { name: "Paracetamol", unitBase: "PIECE" },
    }),
    prisma.medicine.create({
      data: { name: "Amoxicillin", unitBase: "PIECE" },
    }),
    prisma.location.create({
      data: {
        code: `LOC-${randomUUID()}`,
        warehouse: "Kho chính",
        storageType: "THUONG",
      },
    }),
  ]);

  const lot = await prisma.lot.create({
    data: {
      medicineId: medicine.id,
      lotNumber: `LOT-${randomUUID()}`,
    },
  });

  return {
    locationId: location.id,
    medicineId: medicine.id,
    otherMedicineId: otherMedicine.id,
    lotId: lot.id,
  };
}

function command(
  seed: Seed,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: "NHAP",
    locationId: seed.locationId,
    medicineId: seed.medicineId,
    lotId: seed.lotId,
    qtyDelta: 100,
    idempotencyKey: randomUUID(),
    performedBy: "integration-test",
    ...overrides,
  };
}

async function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost/api/inventory/ledger", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function postRaw(body: string): Promise<Response> {
  return POST(
    new Request("http://localhost/api/inventory/ledger", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  await resetTestDatabase(prisma);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await resetTestDatabase(prisma);
  await disconnectPrisma();
});

describe("POST /api/inventory/ledger", () => {
  it("nhập 100 rồi xuất 30 tạo hai ledger và còn tồn 70", async () => {
    const seed = await seedReferences();

    const receipt = await post(command(seed));
    const issue = await post(
      command(seed, {
        type: "XUAT",
        qtyDelta: -30,
        idempotencyKey: randomUUID(),
      }),
    );

    expect(receipt.status).toBe(201);
    expect(issue.status).toBe(201);
    const receiptBody = await receipt.json();
    expect(receiptBody).toMatchObject({
      ledger: {
        id: expect.any(String),
        type: "NHAP",
        locationId: seed.locationId,
        medicineId: seed.medicineId,
        lotId: seed.lotId,
        qtyDelta: 100,
        idempotencyKey: expect.any(String),
        performedBy: "integration-test",
        performedAt: expect.any(String),
      },
      replayed: false,
    });
    expect(receiptBody.ledger).not.toHaveProperty("requestHash");
    expect(await prisma.inventoryLedger.count()).toBe(2);
    await expect(
      prisma.inventoryLedger.findUniqueOrThrow({
        where: { id: receiptBody.ledger.id },
      }),
    ).resolves.toMatchObject({
      type: "NHAP",
      locationId: seed.locationId,
      medicineId: seed.medicineId,
      lotId: seed.lotId,
      qtyDelta: 100,
      performedBy: "integration-test",
    });
    await expect(
      prisma.stockByLocation.findUniqueOrThrow({
        where: {
          locationId_medicineId_lotId: {
            locationId: seed.locationId,
            medicineId: seed.medicineId,
            lotId: seed.lotId,
          },
        },
      }),
    ).resolves.toMatchObject({ qtyOnHand: 70 });
  });

  it("rollback toàn bộ khi xuất quá tồn", async () => {
    const seed = await seedReferences();
    await post(command(seed, { qtyDelta: 70 }));

    const response = await post(
      command(seed, {
        type: "XUAT",
        qtyDelta: -71,
        idempotencyKey: randomUUID(),
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INSUFFICIENT_STOCK" },
    });
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(70);
  });

  it("không cho điều chỉnh đi qua legacy ledger endpoint", async () => {
    const seed = await seedReferences();
    const response = await post(command(seed, { type: "DIEU_CHINH", qtyDelta: -3, reason: "Kiểm kê legacy", performedBy: "caller-value" }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("replay cùng idempotency key mà không đổi tồn lần hai", async () => {
    const seed = await seedReferences();
    const idempotencyKey = randomUUID();
    const payload = command(seed, { idempotencyKey });

    const first = await post(payload);
    const replay = await post(payload);

    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ replayed: true });
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(100);
  });

  it("từ chối idempotency key được dùng lại cho payload khác", async () => {
    const seed = await seedReferences();
    const idempotencyKey = randomUUID();
    await post(command(seed, { idempotencyKey }));

    const response = await post(
      command(seed, { idempotencyKey, qtyDelta: 50 }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_CONFLICT" },
    });
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(100);
  });

  it.each([
    ["NHAP", 0],
    ["NHAP", -10],
    ["XUAT", 10],
    ["XUAT", 0],
  ])("từ chối dấu quantity sai cho %s %i", async (type, qtyDelta) => {
    const seed = await seedReferences();
    const response = await post(command(seed, { type, qtyDelta }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("từ chối khi lô không thuộc thuốc", async () => {
    const seed = await seedReferences();
    const response = await post(
      command(seed, { medicineId: seed.otherMedicineId }),
    );

    expect(response.status).toBe(400);
    expect(await prisma.inventoryLedger.count()).toBe(0);
    expect(await prisma.stockByLocation.count()).toBe(0);
  });

  it("từ chối ghi ledger tại vị trí đã ngừng sử dụng", async () => {
    const seed = await seedReferences();
    await prisma.location.update({ where: { id: seed.locationId }, data: { active: false } });
    const response = await post(command(seed));

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("INACTIVE_REFERENCE");
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("từ chối ghi ledger cho thuốc đã ngừng sử dụng", async () => {
    const seed = await seedReferences();
    await prisma.medicine.update({ where: { id: seed.medicineId }, data: { active: false } });
    const response = await post(command(seed));

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("INACTIVE_REFERENCE");
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });

  it("serialize hai lần xuất đồng thời để không làm âm tồn", async () => {
    const seed = await seedReferences();
    await post(command(seed, { qtyDelta: 10 }));

    const responses = await Promise.all([
      post(
        command(seed, {
          type: "XUAT",
          qtyDelta: -7,
          idempotencyKey: randomUUID(),
        }),
      ),
      post(
        command(seed, {
          type: "XUAT",
          qtyDelta: -7,
          idempotencyKey: randomUUID(),
        }),
      ),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(3);
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  it("hai mutation hợp lệ đồng thời không làm mất update", async () => {
    const seed = await seedReferences();

    const responses = await Promise.all([
      post(command(seed, { qtyDelta: 40, idempotencyKey: randomUUID() })),
      post(command(seed, { qtyDelta: 60, idempotencyKey: randomUUID() })),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 201,
    ]);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(100);
    expect(await prisma.inventoryLedger.count()).toBe(2);
  });

  it("hai request đồng thời cùng key chỉ tạo một biến động", async () => {
    const seed = await seedReferences();
    const payload = command(seed, { idempotencyKey: randomUUID() });

    const responses = await Promise.all([post(payload), post(payload)]);
    const bodies = await Promise.all(responses.map((response) => response.json()));

    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ]);
    expect(bodies.map((body) => body.replayed).sort()).toEqual([false, true]);
    expect(await prisma.inventoryLedger.count()).toBe(1);
    expect((await prisma.stockByLocation.findFirstOrThrow()).qtyOnHand).toBe(100);
  });

  it("canonicalize UUID trước khi tính fingerprint idempotency", async () => {
    const seed = await seedReferences();
    const idempotencyKey = randomUUID();
    const lowerCasePayload = command(seed, { idempotencyKey });
    const upperCasePayload = {
      ...lowerCasePayload,
      locationId: seed.locationId.toUpperCase(),
      medicineId: seed.medicineId.toUpperCase(),
      lotId: seed.lotId.toUpperCase(),
    };

    expect((await post(lowerCasePayload)).status).toBe(201);
    const replay = await post(upperCasePayload);

    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ replayed: true });
    expect(await prisma.inventoryLedger.count()).toBe(1);
  });

  it("trả validation error cho JSON malformed", async () => {
    const response = await postRaw('{"type":');

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "JSON request không hợp lệ.",
      },
    });
  });

  it("fail closed khi route bị gọi ở production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const response = await postRaw("{}");

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INTERNAL_ERROR" },
    });
    expect(await prisma.inventoryLedger.count()).toBe(0);
  });
});
