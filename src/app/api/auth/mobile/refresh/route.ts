import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { FEATURE_FLAG_MOBILE, isFeatureEnabled, PLAN_UPGRADE_REQUIRED_CODE, PLAN_UPGRADE_REQUIRED_MESSAGE } from "@/server/entitlement/feature-flags";
import { getPrismaClient } from "@/server/db/prisma";
import { refreshSession } from "@/server/auth/application/auth-service";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  // Gói không có tính năng app mobile (ALLOW_MOBILE): không cấp hay làm mới phiên cho app. Đường này nằm ngoài proxy nên kiểm tra tại đây.
  if (!isFeatureEnabled(await getEntitlementState(), FEATURE_FLAG_MOBILE)) return Response.json({ error: { code: PLAN_UPGRADE_REQUIRED_CODE, message: PLAN_UPGRADE_REQUIRED_MESSAGE } }, { status: 403 });
  try {
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    const result = token ? await refreshSession(getPrismaClient(), token) : null;
    if (!result) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    return Response.json({ accessToken: result.token, refreshToken: result.refreshToken, expiresIn: 900, user: { displayName: result.displayName } });
  } catch (error) {
    return internalErrorResponse("auth_mobile_refresh_unhandled_error", error, "Không thể làm mới phiên đăng nhập.");
  }
}
