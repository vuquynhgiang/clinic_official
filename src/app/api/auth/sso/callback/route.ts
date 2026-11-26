import { timingSafeEqual } from "node:crypto";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { SSO_CALLBACK_PATH, SSO_STATE_COOKIE, SsoLoginError, completeSsoLogin, redeemSsoCode } from "@/server/auth/application/sso-login";
import { requestOrigin } from "@/server/auth/http/request-origin";
import { appendSessionCookies } from "@/server/auth/http/session-cookies";

export const runtime = "nodejs";

function cookieValue(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

const sameState = (a: string | null, b: string | null) =>
  !!a && !!b && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Ecosystem trả trình duyệt về đây với `code` và `state`. Kiểm tra `state` khớp cookie đã đặt ở `/start` (chống đăng nhập
 * giả mạo), đổi mã lấy thành viên rồi tạo phiên. Mọi thất bại đều quay về trang đăng nhập với một mã lỗi chung.
 */
export async function GET(request: Request): Promise<Response> {
  const origin = requestOrigin(request);
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const clearState = `${SSO_STATE_COOKIE}=; Path=/api/auth/sso; HttpOnly; SameSite=Lax; Max-Age=0`;
  const fail = (reason: string) =>
    new Response(null, { status: 303, headers: { location: `${origin}/login?sso_error=${reason}`, "cache-control": "no-store", "referrer-policy": "no-referrer", "set-cookie": clearState } });

  if (!code || !sameState(state, cookieValue(request, SSO_STATE_COOKIE))) return fail("state");
  try {
    const identity = await redeemSsoCode(code, `${origin}${SSO_CALLBACK_PATH}`);
    const session = await completeSsoLogin(getPrismaClient(), identity, await getEntitlementState());
    const headers = new Headers({ location: `${origin}/`, "cache-control": "no-store", "referrer-policy": "no-referrer" });
    headers.append("set-cookie", clearState);
    appendSessionCookies(headers, session);
    return new Response(null, { status: 303, headers });
  } catch (error) {
    if (error instanceof SsoLoginError) return fail(error.reason);
    console.error("auth_sso_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return fail("unavailable");
  }
}
