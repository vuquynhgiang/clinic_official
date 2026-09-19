import type { PrismaClient } from "@/generated/prisma/client";
import { hashPassword, verifyPassword } from "../domain/password";
import {
  createSessionToken,
  hashSessionToken,
  sessionExpiry,
} from "../domain/session";

export const AUTH_ERROR = "AUTH_ERROR" as const;

export class AuthError extends Error {
  readonly code = AUTH_ERROR;

  constructor(message = "Thông tin đăng nhập không hợp lệ.") {
    super(message);
    this.name = "AuthError";
  }
}

type Clock = () => Date;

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

  const token = createSessionToken();
  const current = now();
  await prisma.$transaction([
    prisma.authSession.create({
      data: {
        doctorId: doctor.id,
        tokenHash: hashSessionToken(token),
        expiresAt: sessionExpiry(current),
        lastActivityAt: current,
      },
    }),
    prisma.auditEvent.create({
      data: {
        actorId: doctor.id,
        action: "AUTH_LOGIN_SUCCEEDED",
        objectType: "DoctorAccount",
        objectId: doctor.id,
        correlationId: input.correlationId,
      },
    }),
  ]);

  return { token, doctorId: doctor.id, displayName: doctor.displayName, expiresAt: sessionExpiry(current) };
}

export async function revokeSession(prisma: PrismaClient, token: string, now: Clock = () => new Date()) {
  const session = await prisma.authSession.findUnique({ where: { tokenHash: hashSessionToken(token) } });
  if (!session || session.revokedAt) return;
  await prisma.$transaction([
    prisma.authSession.update({ where: { id: session.id }, data: { revokedAt: now() } }),
    prisma.auditEvent.create({
      data: { actorId: session.doctorId, action: "AUTH_LOGOUT", objectType: "AuthSession", objectId: session.id },
    }),
  ]);
}

export async function getAuthenticatedDoctor(prisma: PrismaClient, token: string, now: Clock = () => new Date()) {
  const session = await prisma.authSession.findUnique({ where: { tokenHash: hashSessionToken(token) }, include: { doctor: true } });
  if (!session || session.revokedAt || !session.doctor.active) return null;
  const current = now();
  if (session.expiresAt <= current) {
    await prisma.authSession.update({ where: { id: session.id }, data: { revokedAt: current } });
    return null;
  }
  const nextExpiry = sessionExpiry(current);
  await prisma.authSession.update({ where: { id: session.id }, data: { lastActivityAt: current, expiresAt: nextExpiry } });
  return { id: session.doctor.id, username: session.doctor.username, displayName: session.doctor.displayName, sessionId: session.id };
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
