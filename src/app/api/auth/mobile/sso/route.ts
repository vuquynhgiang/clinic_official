import { z } from "zod";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { FEATURE_FLAG_MOBILE, isFeatureEnabled, PLAN_UPGRADE_REQUIRED_CODE, PLAN_UPGRADE_REQUIRED_MESSAGE } from "@/server/entitlement/feature-flags";
import { SSO_CALLBACK_PATH, SsoLoginError, completeSsoLogin, redeemSsoCode } from "@/server/auth/application/sso-login";
import { requestOrigin } from "@/server/auth/http/request-origin";

export const runtime = "nodejs";

const schema = z.object({ code: z.string().min(20).max(200), codeVerifier: z.string().min(43).max(128) }).strict();

const MESSAGES: Record<string, string> = {
  denied: "Đăng nhập bằng tài khoản hệ thống không thành công. Vui lòng thử lại.",
  locked: "Tài khoản của bạn ở phòng khám này đã bị khóa.",
  quota: "Phòng khám đã dùng hết số tài khoản của gói cước. Vui lòng liên hệ chủ phòng khám.",
  unavailable: "Không kết nối được hệ thống quản trị. Bạn vẫn có thể đăng nhập bằng tên và mật khẩu của phòng khám.",
  not_configured: "Phòng khám chưa bật đăng nhập bằng tài khoản hệ thống.",
};

/**
 * Đăng nhập một lần cho app mobile: app đã lấy mã từ Ecosystem (`POST /sso/authorize` kèm `code_challenge`), gửi mã và
 * `codeVerifier` (PKCE) lên đây. Đổi mã như bản web (`/api/auth/sso/callback`, cùng `redirect_uri` của phòng khám) rồi trả token
 * giống `/api/auth/mobile/login`.
 */
export async function POST(request: Request): Promise<Response> {
  const entitlement = await getEntitlementState();
  if (!isFeatureEnabled(entitlement, FEATURE_FLAG_MOBILE)) return Response.json({ error: { code: PLAN_UPGRADE_REQUIRED_CODE, message: PLAN_UPGRADE_REQUIRED_MESSAGE } }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Yêu cầu không hợp lệ." } }, { status: 400 });
  try {
    const identity = await redeemSsoCode(parsed.data.code, `${requestOrigin(request)}${SSO_CALLBACK_PATH}`, fetch, parsed.data.codeVerifier);
    const session = await completeSsoLogin(getPrismaClient(), identity, entitlement);
    return Response.json({ accessToken: session.token, refreshToken: session.refreshToken, expiresIn: 900, user: { displayName: session.displayName } });
  } catch (error) {
    if (error instanceof SsoLoginError) {
      const status = error.reason === "unavailable" ? 503 : error.reason === "not_configured" ? 409 : 401;
      return Response.json({ error: { code: `SSO_${error.reason.toUpperCase()}`, message: MESSAGES[error.reason] } }, { status });
    }
    console.error("auth_mobile_sso_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể đăng nhập lúc này." } }, { status: 500 });
  }
}
