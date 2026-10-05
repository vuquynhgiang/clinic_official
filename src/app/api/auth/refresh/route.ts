import { cookies } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { refreshSession } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE } from "@/server/auth/domain/session";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const store = await cookies();
  const clearCookies = () => {
    store.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
    store.set(REFRESH_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
    store.set(ACCESS_EXPIRES_COOKIE, "", { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  };
  try {
    const token = store.get(REFRESH_COOKIE)?.value;
    if (!token) { clearCookies(); return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 }); }
    const result = await refreshSession(getPrismaClient(), token);
    if (!result) { clearCookies(); return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 }); }
    const response = Response.json({ ok: true });
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    response.headers.append("set-cookie", `${SESSION_COOKIE}=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`);
    response.headers.append("set-cookie", `${REFRESH_COOKIE}=${result.refreshToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`);
    response.headers.append("set-cookie", `${ACCESS_EXPIRES_COOKIE}=${result.expiresAt.getTime()}; Path=/; SameSite=Lax; Max-Age=900${secure}`);
    return response;
  } catch (error) {
    return internalErrorResponse("auth_refresh_unhandled_error", error, "Không thể làm mới phiên đăng nhập.");
  }
}
