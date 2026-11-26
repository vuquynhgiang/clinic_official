import type { PrismaClient } from "@/generated/prisma/client";
import { syncAccountWithEcosystem } from "@/server/accounts/application/ecosystem-sync";
import { hashPassword, verifyPassword } from "../domain/password";
import {
  createSessionToken,
  hashSessionToken,
  sessionExpiry,
  refreshExpiry,
} from "../domain/session";
import { randomUUID } from "node:crypto";

export const AUTH_ERROR = "AUTH_ERROR" as const;

export class AuthError extends Error {
  readonly code = AUTH_ERROR;

  constructor(message = "Thông tin đăng nhập không hợp lệ.") {
    super(message);
    this.name = "AuthError";
  }
}

type Clock = () => Date;

/** Người dùng đang đăng nhập. `roles` và `isOwner` là bản chụp vai trò (RBAC); để tùy chọn để chỗ giả lập đăng nhập trong test không phải khai báo. */
export type AuthenticatedDoctor = { id: string; username: string; displayName: string; sessionId: string; roles?: string[]; isOwner?: boolean };

export async function authenticate(
  prisma: PrismaClient,
  input: { username: string; password: string; correlationId?: string },
  now: Clock = () => new Date(),
) {
  const doctor = await prisma.doctorAccount.findUnique({ where: { username: input.username } });
  const valid = doctor?.active ? await verifyPassword(input.password, doctor.passwordHash) : false;

  if (!doctor || !valid) {
    await prisma.auditEvent.create({
      data: {
        actorId: doctor?.id,
        action: "AUTH_LOGIN_FAILED",
        objectType: "DoctorAccount",
        objectId: doctor?.id,
        correlationId: input.correlationId,
      },
    });
    throw new AuthError();
  }

  // Tài khoản liên kết với nhân sự Ecosystem: cập nhật vai trò và kiểm tra có bị khóa không (tối đa 3 giây, lỗi thì dùng bản chụp).
  if (await syncAccountWithEcosystem(prisma, doctor) === "locked") {
    await prisma.auditEvent.create({ data: { actorId: doctor.id, action: "AUTH_LOGIN_FAILED", objectType: "DoctorAccount", objectId: doctor.id, correlationId: input.correlationId, metadata: { reason: "locked_by_ecosystem" } } });
    throw new AuthError();
  }
  return startSession(prisma, doctor, { action: "AUTH_LOGIN_SUCCEEDED", correlationId: input.correlationId }, now);
}

/**
 * Tạo phiên (`AuthSession`) cho một tài khoản đã được xác thực, kèm audit, trong cùng một transaction. Đây là đường DUY NHẤT
 * tạo phiên: đăng nhập bằng mật khẩu và đăng nhập một lần (SSO, `sso-login.ts`) đều đi qua đây.
 */
export async function startSession(
  prisma: PrismaClient,
  doctor: { id: string; displayName: string },
  audit: { action: string; correlationId?: string; metadata?: Record<string, string> },
  now: Clock = () => new Date(),
) {
  const token = createSessionToken();
  const refreshToken = createSessionToken();
  const current = now();
  const accessExpiresAt = sessionExpiry(current);
  const refreshExpiresAt = refreshExpiry(current);
  const tokenFamilyId = randomUUID();
  await prisma.$transaction([
    prisma.authSession.create({
      data: {
        doctorId: doctor.id,
        tokenHash: hashSessionToken(token),
        refreshTokenHash: hashSessionToken(refreshToken),
        tokenFamilyId,
        accessExpiresAt,
        refreshExpiresAt,
        expiresAt: accessExpiresAt,
        lastActivityAt: current,
      },
    }),
    prisma.auditEvent.create({
      data: {
        actorId: doctor.id,
        action: audit.action,
        objectType: "DoctorAccount",
        objectId: doctor.id,
        correlationId: audit.correlationId,
        ...(audit.metadata ? { metadata: audit.metadata } : {}),
      },
    }),
  ]);

  return { token, refreshToken, doctorId: doctor.id, displayName: doctor.displayName, expiresAt: accessExpiresAt, refreshExpiresAt };
}

export async function revokeSession(prisma: PrismaClient, token: string, now: Clock = () => new Date()) {
  const hash = hashSessionToken(token);
  const session = await prisma.authSession.findUnique({ where: { tokenHash: hash } }) ?? await prisma.authSession.findUnique({ where: { refreshTokenHash: hash } });
  if (!session || session.revokedAt) return;
  const current = now();
  await prisma.$transaction([
    prisma.authSession.updateMany({ where: session.tokenFamilyId ? { tokenFamilyId: session.tokenFamilyId, revokedAt: null } : { id: session.id }, data: { revokedAt: current } }),
    prisma.auditEvent.create({
      data: { actorId: session.doctorId, action: "AUTH_LOGOUT", objectType: "AuthSession", objectId: session.id },
    }),
  ]);
}

export async function getAuthenticatedDoctor(prisma: PrismaClient, token: string, now: Clock = () => new Date()): Promise<AuthenticatedDoctor | null> {
  const session = await prisma.authSession.findUnique({ where: { tokenHash: hashSessionToken(token) }, include: { doctor: true } });
  if (!session || session.revokedAt || !session.doctor.active) return null;
  const current = now();
  const accessExpiresAt = session.accessExpiresAt ?? session.expiresAt;
  if (accessExpiresAt <= current) {
    return null;
  }
  return { id: session.doctor.id, username: session.doctor.username, displayName: session.doctor.displayName, sessionId: session.id, roles: session.doctor.roles, isOwner: session.doctor.isOwner };
}

/** Rotate a refresh token. Reuse of a rotated token revokes its entire family. */
export async function refreshSession(prisma: PrismaClient, refreshToken: string, now: Clock = () => new Date()) {
  const session = await prisma.authSession.findUnique({ where: { refreshTokenHash: hashSessionToken(refreshToken) }, include: { doctor: true } });
  const current = now();
  if (!session) return null;
  if (session.rotatedAt) {
    if (session.tokenFamilyId) await prisma.authSession.updateMany({ where: { tokenFamilyId: session.tokenFamilyId, revokedAt: null }, data: { revokedAt: current } });
    return null;
  }
  if (!session.doctor.active || session.revokedAt || !session.refreshExpiresAt || session.refreshExpiresAt <= current) return null;
  // Làm mới phiên là dịp đồng bộ lại vai trò (tối đa 10 phút một lần); nhân sự đã bị khóa bên Ecosystem thì không được gia hạn phiên.
  if (await syncAccountWithEcosystem(prisma, session.doctor, { onlyIfStale: true }) === "locked") return null;
  const accessToken = createSessionToken();
  const nextRefreshToken = createSessionToken();
  const accessExpiresAt = sessionExpiry(current);
  const rotated = await prisma.$transaction(async (transaction) => {
    const claimed = await transaction.authSession.updateMany({ where: { id: session.id, rotatedAt: null, revokedAt: null }, data: { rotatedAt: current, revokedAt: current } });
    if (claimed.count !== 1) return false;
    await transaction.authSession.create({ data: { doctorId: session.doctorId, tokenHash: hashSessionToken(accessToken), refreshTokenHash: hashSessionToken(nextRefreshToken), tokenFamilyId: session.tokenFamilyId ?? randomUUID(), accessExpiresAt, refreshExpiresAt: session.refreshExpiresAt, expiresAt: accessExpiresAt, lastActivityAt: current } });
    return true;
  });
  if (!rotated) {
    if (session.tokenFamilyId) await prisma.authSession.updateMany({ where: { tokenFamilyId: session.tokenFamilyId, revokedAt: null }, data: { revokedAt: current } });
    return null;
  }
  return { token: accessToken, refreshToken: nextRefreshToken, doctorId: session.doctorId, displayName: session.doctor.displayName, expiresAt: accessExpiresAt, refreshExpiresAt: session.refreshExpiresAt };
}

export async function changePassword(
  prisma: PrismaClient,
  input: { doctorId: string; currentPassword: string; newPassword: string; currentSessionId: string },
  now: Clock = () => new Date(),
) {
  const doctor = await prisma.doctorAccount.findUnique({ where: { id: input.doctorId } });
  if (!doctor || !(await verifyPassword(input.currentPassword, doctor.passwordHash))) throw new AuthError("Mật khẩu hiện tại không đúng.");
  const passwordHash = await hashPassword(input.newPassword);
  const current = now();
  await prisma.$transaction([
    prisma.doctorAccount.update({ where: { id: doctor.id }, data: { passwordHash } }),
    prisma.authSession.updateMany({ where: { doctorId: doctor.id, id: { not: input.currentSessionId }, revokedAt: null }, data: { revokedAt: current } }),
    prisma.auditEvent.create({ data: { actorId: doctor.id, action: "AUTH_PASSWORD_CHANGED", objectType: "DoctorAccount", objectId: doctor.id } }),
  ]);
}
