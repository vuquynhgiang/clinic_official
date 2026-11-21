import { z } from "zod";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { FEATURE_FLAG_MOBILE, isFeatureEnabled, PLAN_UPGRADE_REQUIRED_CODE, PLAN_UPGRADE_REQUIRED_MESSAGE } from "@/server/entitlement/feature-flags";
import { getPrismaClient } from "@/server/db/prisma";
import { loginUsername } from "@/server/tenancy/login-username";
import { authenticate, AuthError } from "@/server/auth/application/auth-service";

export const runtime = "nodejs";
const schema = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

export async function POST(request: Request): Promise<Response> {
  // Gói không có tính năng app mobile (ALLOW_MOBILE): không cấp hay làm mới phiên cho app. Đường này nằm ngoài proxy nên kiểm tra tại đây.
  if (!isFeatureEnabled(await getEntitlementState(), FEATURE_FLAG_MOBILE)) return Response.json({ error: { code: PLAN_UPGRADE_REQUIRED_CODE, message: PLAN_UPGRADE_REQUIRED_MESSAGE } }, { status: 403 });
  try {
    const input = schema.parse(await request.json());
    const result = await authenticate(getPrismaClient(), { ...input, username: await loginUsername(input.username) }, () => new Date());
    return Response.json({ accessToken: result.token, refreshToken: result.refreshToken, expiresIn: 900, user: { displayName: result.displayName } });
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) return Response.json({ error: { code: "AUTH_ERROR", message: "Tên đăng nhập hoặc mật khẩu không hợp lệ." } }, { status: 401 });
    console.error("auth_mobile_login_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đăng nhập lúc này." } }, { status: 500 });
  }
}
