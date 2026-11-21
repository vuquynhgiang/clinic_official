import { z } from "zod";
import { getPrismaClient } from "@/server/db/prisma";
import { authenticate, AuthError } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE } from "@/server/auth/domain/session";
import { currentTenantId } from "@/server/tenancy/tenant-context";
import { loginUsername } from "@/server/tenancy/login-username";

export const runtime = "nodejs";

const schema = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export async function POST(request: Request): Promise<Response> {
  let rateKey = "";
  try {
    const body = schema.parse(await request.json());
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const key = `${currentTenantId() ?? "default"}:${forwarded || "unknown"}:${body.username.toLowerCase()}`;
    rateKey = key;
    const now = Date.now();
    const current = attempts.get(key);
    if (current && current.resetAt > now && current.count >= MAX_ATTEMPTS) {
      return Response.json({ error: { code: "RATE_LIMITED", message: "Thử đăng nhập quá nhiều lần. Vui lòng thử lại sau." } }, { status: 429, headers: { "retry-after": String(Math.ceil((current.resetAt - now) / 1000)) } });
    }
    const result = await authenticate(getPrismaClient(), { ...body, username: await loginUsername(body.username) }, () => new Date());
    attempts.delete(key);
    const response = Response.json({ doctor: { displayName: result.displayName } });
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    response.headers.append("set-cookie", `${SESSION_COOKIE}=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`);
    response.headers.append("set-cookie", `${REFRESH_COOKIE}=${result.refreshToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`);
    response.headers.append("set-cookie", `${ACCESS_EXPIRES_COOKIE}=${result.expiresAt.getTime()}; Path=/; SameSite=Lax; Max-Age=900${secure}`);
    return response;
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) {
      if (rateKey) {
        const current = attempts.get(rateKey);
        const now = Date.now();
        attempts.set(rateKey, { count: current && current.resetAt > now ? current.count + 1 : 1, resetAt: current && current.resetAt > now ? current.resetAt : now + WINDOW_MS });
      }
      return Response.json({ error: { code: "AUTH_ERROR", message: "Tên đăng nhập hoặc mật khẩu không hợp lệ." } }, { status: 401 });
    }
    console.error("auth_login_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đăng nhập lúc này." } }, { status: 500 });
  }
}
