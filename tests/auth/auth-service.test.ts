import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { authenticate, AuthError, changePassword, getAuthenticatedDoctor, revokeSession } from "@/server/auth/application/auth-service";
import { hashPassword, verifyPassword } from "@/server/auth/domain/password";

type FakePrisma = {
  doctorAccount: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  authSession: { create: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> };
  auditEvent: { create: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

function prismaFake(): FakePrisma {
  return {
    doctorAccount: { findUnique: vi.fn(), update: vi.fn() },
    authSession: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    auditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (operations: unknown[] | ((tx: FakePrisma) => unknown)) => typeof operations === "function" ? operations(prismaFake()) : operations),
  };
}

describe("auth service", () => {
  it("đăng nhập đúng tạo session và audit", async () => {
    const prisma = prismaFake();
    const passwordHash = await hashPassword("correct password");
    prisma.doctorAccount.findUnique.mockResolvedValue({ id: "doctor-1", username: "doctor", displayName: "Bác sĩ An", passwordHash, active: true });
    const result = await authenticate(prisma as unknown as PrismaClient, { username: "doctor", password: "correct password" }, () => new Date("2026-09-19T10:00:00Z"));
    expect(result.doctorId).toBe("doctor-1");
    expect(prisma.authSession.create).toHaveBeenCalledOnce();
    expect(prisma.auditEvent.create).toHaveBeenCalledOnce();
  });

  it("sai thông tin không phân biệt account và ghi audit thất bại", async () => {
    const prisma = prismaFake();
    prisma.doctorAccount.findUnique.mockResolvedValue(null);
    await expect(authenticate(prisma as unknown as PrismaClient, { username: "unknown", password: "wrong" })).rejects.toBeInstanceOf(AuthError);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "AUTH_LOGIN_FAILED" }) }));
    expect(prisma.authSession.create).not.toHaveBeenCalled();
  });

  it("session hết hạn bị từ chối", async () => {
    const prisma = prismaFake();
    prisma.authSession.findUnique.mockResolvedValue({ id: "session-1", doctorId: "doctor-1", revokedAt: null, expiresAt: new Date("2026-09-19T09:59:00Z"), doctor: { id: "doctor-1", username: "doctor", displayName: "Bác sĩ An", active: true } });
    await expect(getAuthenticatedDoctor(prisma as unknown as PrismaClient, "token", () => new Date("2026-09-19T10:00:00Z"))).resolves.toBeNull();
    expect(prisma.authSession.update).not.toHaveBeenCalled();
  });

  it("logout revoke session và ghi audit", async () => {
    const prisma = prismaFake();
    prisma.authSession.findUnique.mockResolvedValue({ id: "session-1", doctorId: "doctor-1", revokedAt: null });
    await revokeSession(prisma as unknown as PrismaClient, "token");
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "session-1" } }));
    expect(prisma.auditEvent.create).toHaveBeenCalledOnce();
  });

  it("đổi mật khẩu revoke session cũ và giữ mật khẩu mới", async () => {
    const prisma = prismaFake();
    prisma.doctorAccount.findUnique.mockResolvedValue({ id: "doctor-1", passwordHash: await hashPassword("old password") });
    await changePassword(prisma as unknown as PrismaClient, { doctorId: "doctor-1", currentPassword: "old password", newPassword: "new password valid", currentSessionId: "session-current" });
    const update = prisma.doctorAccount.update.mock.calls[0]?.[0];
    expect(await verifyPassword("new password valid", update.data.passwordHash)).toBe(true);
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: "session-current" } }) }));
  });
});
