import { randomBytes } from "node:crypto";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { SSO_CALLBACK_PATH, SSO_STATE_COOKIE, ssoConfig } from "@/server/auth/application/sso-login";
import { requestOrigin } from "@/server/auth/http/request-origin";

export const runtime = "nodejs";

/**
 * Bắt đầu đăng nhập một lần: tạo `state` chống giả mạo (lưu cookie riêng của tên miền phòng khám này) rồi chuyển trình duyệt
 * sang trang xác thực của Ecosystem. Ecosystem trả về `/api/auth/sso/callback?code&state`.
 */
export async function GET(request: Request): Promise<Response> {
  const origin = requestOrigin(request);
  const cfg = ssoConfig();
  if (!cfg) return Response.redirect(`${origin}/login?sso_error=not_configured`, 303);
  const entitlement = (await getEntitlementState()).entitlement;
  if (!entitlement) return Response.redirect(`${origin}/login?sso_error=unavailable`, 303);

  const state = randomBytes(24).toString("base64url");
  const target = new URL(`${cfg.webUrl}/sso/authorize`);
  target.searchParams.set("tenant_id", entitlement.tenantId);
  target.searchParams.set("redirect_uri", `${origin}${SSO_CALLBACK_PATH}`);
  target.searchParams.set("state", state);

  const secure = origin.startsWith("https://") ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      location: target.toString(),
      "cache-control": "no-store",
      // SameSite=Lax: cookie vẫn được gửi khi Ecosystem chuyển trình duyệt quay lại bằng một điều hướng GET cấp cao nhất.
      "set-cookie": `${SSO_STATE_COOKIE}=${state}; Path=/api/auth/sso; HttpOnly; SameSite=Lax; Max-Age=300${secure}`,
    },
  });
}
