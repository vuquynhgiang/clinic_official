import { getPrismaClient } from "@/server/db/prisma";
import { revokeSession } from "@/server/auth/application/auth-service";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (token) await revokeSession(getPrismaClient(), token);
    return Response.json({ ok: true });
  } catch (error) {
    return internalErrorResponse("auth_mobile_logout_unhandled_error", error, "Không thể đăng xuất.");
  }
}
