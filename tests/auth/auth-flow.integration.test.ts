import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/domain/password";
import { authenticate, getAuthenticatedDoctor, revokeSession } from "@/server/auth/application/auth-service";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();

beforeEach(async () => {
  await resetTestDatabase(prisma);
  await prisma.doctorAccount.create({
    data: {
      username: "doctor",
      displayName: "Bác sĩ",
      passwordHash: await hashPassword("your-password-12+"),
    },
  });
});

afterAll(async () => {
  await resetTestDatabase(prisma);
  await disconnectPrisma();
});

describe("Epic 1 auth regression flow", () => {
  it("đăng nhập → session hợp lệ → logout → đăng nhập lại", async () => {
    const first = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    await expect(getAuthenticatedDoctor(prisma, first.token)).resolves.toMatchObject({ id: first.doctorId, displayName: "Bác sĩ" });

    await revokeSession(prisma, first.token);
    await expect(getAuthenticatedDoctor(prisma, first.token)).resolves.toBeNull();

    const second = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    expect(second.token).not.toBe(first.token);
    await expect(getAuthenticatedDoctor(prisma, second.token)).resolves.toMatchObject({ id: second.doctorId, displayName: "Bác sĩ" });
  });
});
