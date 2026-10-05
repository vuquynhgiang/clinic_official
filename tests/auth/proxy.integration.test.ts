import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { hashPassword } from "@/server/auth/domain/password";
import { authenticate } from "@/server/auth/application/auth-service";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";
import { SESSION_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE } from "@/server/auth/domain/session";
import { proxy } from "@/proxy";

const prisma = getPrismaClient();

beforeEach(async () => {
  await resetTestDatabase(prisma);
  await prisma.doctorAccount.create({
    data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") },
  });
});

afterAll(async () => {
  await resetTestDatabase(prisma);
  await disconnectPrisma();
});

function requestWithCookies(cookies: Record<string, string>) {
  const cookieHeader = Object.entries(cookies).map(([key, value]) => `${key}=${value}`).join("; ");
  return new NextRequest("http://localhost/patients", { headers: cookieHeader ? { cookie: cookieHeader } : undefined });
}

describe("proxy: tự refresh access token khi hết hạn nhưng refresh token còn hạn", () => {
  it("access token còn hạn, không có cookie thời hạn → fallback query DB, không đổi cookie", async () => {
    const auth = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    const response = await proxy(requestWithCookies({ [SESSION_COOKIE]: auth.token, [REFRESH_COOKIE]: auth.refreshToken }));
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("cookie thời hạn còn tương lai → bỏ qua query DB (fast path), không đổi cookie", async () => {
    const auth = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    // Phá hỏng access token trong DB để chứng minh proxy KHÔNG query DB ở nhánh này — nếu nó
    // có query, token hỏng sẽ khiến request rơi vào nhánh refresh/redirect thay vì đi tiếp.
    await prisma.authSession.updateMany({ where: { doctorId: auth.doctorId }, data: { revokedAt: new Date() } });
    const futureExpiry = Date.now() + 60_000;
    const response = await proxy(requestWithCookies({ [SESSION_COOKIE]: auth.token, [REFRESH_COOKIE]: auth.refreshToken, [ACCESS_EXPIRES_COOKIE]: String(futureExpiry) }));
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("cookie thời hạn đã quá khứ → fallback query DB như bình thường (không tin cookie mù quáng)", async () => {
    const auth = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    const pastExpiry = Date.now() - 60_000;
    const response = await proxy(requestWithCookies({ [SESSION_COOKIE]: auth.token, [REFRESH_COOKIE]: auth.refreshToken, [ACCESS_EXPIRES_COOKIE]: String(pastExpiry) }));
    // accessExpiresAt thật trong DB vẫn còn hạn (authenticate() mới set ACCESS_TOKEN_TTL_MS),
    // nên query DB fallback vẫn xác nhận hợp lệ → không set cookie mới.
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("access token hết hạn, refresh token còn hạn → tự rotate, set cookie mới", async () => {
    const auth = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    // Giả lập access token hết hạn: set accessExpiresAt về quá khứ trực tiếp trong DB.
    await prisma.authSession.updateMany({ where: { doctorId: auth.doctorId }, data: { accessExpiresAt: new Date(Date.now() - 1000) } });

    const response = await proxy(requestWithCookies({ [SESSION_COOKIE]: auth.token, [REFRESH_COOKIE]: auth.refreshToken }));
    const setCookieHeader = response.headers.get("set-cookie") ?? "";
    expect(setCookieHeader).toContain(SESSION_COOKIE);
    expect(setCookieHeader).toContain(REFRESH_COOKIE);
    expect(setCookieHeader).toContain(ACCESS_EXPIRES_COOKIE);
    expect(setCookieHeader).not.toContain(auth.token);
    expect(setCookieHeader).not.toContain(auth.refreshToken);
  });

  it("access token lẫn refresh token đều hết hạn → không set cookie, request đi tiếp để trang tự redirect login", async () => {
    const auth = await authenticate(prisma, { username: "doctor", password: "your-password-12+" });
    await prisma.authSession.updateMany({ where: { doctorId: auth.doctorId }, data: { accessExpiresAt: new Date(Date.now() - 1000), refreshExpiresAt: new Date(Date.now() - 1000) } });

    const response = await proxy(requestWithCookies({ [SESSION_COOKIE]: auth.token, [REFRESH_COOKIE]: auth.refreshToken }));
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("không có cookie nào → đi tiếp bình thường, không lỗi", async () => {
    const response = await proxy(requestWithCookies({}));
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
