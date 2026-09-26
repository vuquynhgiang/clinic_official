import { z } from "zod";
import { getPrismaClient } from "@/server/db/prisma";
import { authenticate, AuthError } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE } from "@/server/auth/domain/session";

export const runtime = "nodejs";

const schema = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

export async function POST(request: Request): Promise<Response> {
  try {
    const body = schema.parse(await request.json());
    const result = await authenticate(getPrismaClient(), body, () => new Date());
    const response = Response.json({ doctor: { displayName: result.displayName } });
    response.headers.append("set-cookie", `${SESSION_COOKIE}=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
    return response;
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) {
      return Response.json({ error: { code: "AUTH_ERROR", message: "Tên đăng nhập hoặc mật khẩu không hợp lệ." } }, { status: 401 });
    }
    console.error("auth_login_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đăng nhập lúc này." } }, { status: 500 });
  }
}
