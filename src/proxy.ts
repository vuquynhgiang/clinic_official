import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPrismaClient } from "@/server/db/prisma";
import { getAuthenticatedDoctor, refreshSession } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE } from "@/server/auth/domain/session";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isFeatureEnabled, PLAN_UPGRADE_REQUIRED_CODE, PLAN_UPGRADE_REQUIRED_MESSAGE, requiredFlagsForRequest } from "@/server/entitlement/feature-flags";
import { loadTenantConfig } from "@/server/tenancy/tenant-config";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { signTenantHeader, TENANT_HEADER } from "@/server/tenancy/tenant-header";
import { resolveTenant } from "@/server/tenancy/tenant-resolution";
import { takeTenantSlot, tenantRateLimit } from "@/server/tenancy/tenant-rate-limit";
import { isArchivedStatus, isReadOnlyStatus, isWriteApiRequest, SUBSCRIPTION_ARCHIVED_CODE, SUBSCRIPTION_ARCHIVED_MESSAGE, SUBSCRIPTION_READ_ONLY_CODE, SUBSCRIPTION_READ_ONLY_MESSAGE } from "@/server/entitlement/read-only";

export const config = {
  matcher: [
    // Mọi route trừ static assets, favicon/icon. Route auth cũng qua proxy để xác định tenant theo host (chế độ nhiều tenant),
    // nhưng không chạy logic phiên/chế độ chỉ xem (tự quản lý cookie riêng).
    "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
  ],
};

// Session guard (session-guard.ts) trước đây chỉ verify access token (15') — hết hạn là đá
// về /login ngay, dù refresh token (7 ngày) còn nguyên, vì không có gì tự gọi refresh trước
// khi trang/API render. Proxy này chạy trước mọi request để lấp chỗ đó: access token còn
// sống thì đi tiếp bình thường (không động vào cookie); hết hạn mà refresh token còn hạn thì
// tự rotate và ghi đè cookie mới lên response trước khi request tới route/trang thật.
export async function proxy(request: NextRequest) {
  // Header tenant chỉ do proxy đặt: bỏ mọi giá trị client tự gửi.
  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.delete(TENANT_HEADER);
  // Chế độ nhiều tenant: host -> tenant (tên miền lạ hoặc tenant đã lưu trữ thì 404; tenant tạm ngưng vẫn vào, chỉ xem, ADR D48),
  // nạp cấu hình, gắn header đã ký cho route/trang.
  if (process.env.TENANCY_MODE === "shared") {
    const tenant = await resolveTenant(request.headers.get("host"));
    if (!tenant) return new NextResponse("Not found", { status: 404 });
    const { tenantId } = tenant;
    // Giới hạn tốc độ theo tenant (chỉ API, trừ health) để một tenant không làm nghẽn các tenant dùng chung database.
    const pathname = request.nextUrl.pathname;
    if (pathname.startsWith("/api/") && pathname !== "/api/health") {
      const slot = takeTenantSlot(tenantId, tenantRateLimit());
      if (!slot.allowed) {
        console.warn("tenant_rate_limited", { tenantId, path: pathname });
        return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Phòng khám gửi quá nhiều yêu cầu, thử lại sau ít giây." } }, { status: 429, headers: { "retry-after": String(slot.retryAfterSeconds) } });
      }
    }
    const tenantConfig = await loadTenantConfig(tenantId);
    forwardedHeaders.set(TENANT_HEADER, signTenantHeader(tenantId));
    return runWithTenant(tenantId, () => handle(request, forwardedHeaders, tenant.status === "SUSPENDED"), tenantConfig);
  }
  return handle(request, forwardedHeaders, false);
}

/** `tenantSuspended`: trạng thái Ecosystem đã đẩy sang bảng `tenants` (chế độ nhiều tenant). Chặn ghi kể cả khi không hỏi được Ecosystem. */
async function handle(request: NextRequest, forwardedHeaders: Headers, tenantSuspended: boolean) {
  const next = () => NextResponse.next({ request: { headers: forwardedHeaders } });
  if (request.nextUrl.pathname.startsWith("/api/auth")) return next();
  // Chế độ chỉ xem theo thuê bao (Ecosystem): chặn một chỗ mọi API ghi, không sửa từng route. Chưa cấu hình Ecosystem hoặc
  // không lấy được trạng thái thì không chặn (xem entitlement-client.ts) để tránh khóa nhầm phòng khám đang khám bệnh.
  // Chỉ áp cho request có kèm thông tin đăng nhập (cookie web hoặc Bearer của mobile). Request vô danh đi tiếp để route trả 401: nếu
  // chặn trước xác thực thì người hết phiên bị 403 "chỉ xem" thay vì 401 (client không biết phải đăng nhập lại) và ai cũng kích được
  // lần gọi Ecosystem.
  const hasCredentials = Boolean(request.cookies.get(SESSION_COOKIE)?.value || request.cookies.get(REFRESH_COOKIE)?.value || request.headers.get("authorization"));
  if (hasCredentials) {
    const pathname = request.nextUrl.pathname;
    const requiredFlags = requiredFlagsForRequest(pathname, request.headers.get("authorization")?.startsWith("Bearer ") ?? false);
    const isWrite = isWriteApiRequest(request.method, pathname);
    const isApi = pathname.startsWith("/api/") && pathname !== "/api/health";
    if (requiredFlags.length > 0 || isWrite || isApi) {
      const state = await getEntitlementState();
      // Đã lưu trữ: chặn mọi API, kể cả đọc (ADR D48). Ở chế độ nhiều tenant tenant lưu trữ đã bị 404 từ bước nhận diện; đây là lớp cho
      // chế độ một tenant và cho lúc Ecosystem đã lưu trữ nhưng lần đẩy trạng thái chưa tới.
      if (isApi && isArchivedStatus(state.entitlement?.status)) {
        return NextResponse.json({ error: { code: SUBSCRIPTION_ARCHIVED_CODE, message: SUBSCRIPTION_ARCHIVED_MESSAGE } }, { status: 403 });
      }
      // Cờ gói áp cho mọi phương thức (kể cả đọc); chế độ chỉ xem chỉ áp cho API ghi.
      if (requiredFlags.some((flag) => !isFeatureEnabled(state, flag))) {
        return NextResponse.json({ error: { code: PLAN_UPGRADE_REQUIRED_CODE, message: PLAN_UPGRADE_REQUIRED_MESSAGE } }, { status: 403 });
      }
      if (isWrite && (tenantSuspended || isReadOnlyStatus(state.entitlement?.status))) {
        return NextResponse.json({ error: { code: SUBSCRIPTION_READ_ONLY_CODE, message: SUBSCRIPTION_READ_ONLY_MESSAGE } }, { status: 403 });
      }
    }
  }
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  const expiresAtRaw = request.cookies.get(ACCESS_EXPIRES_COOKIE)?.value;
  const expiresAt = expiresAtRaw ? Number(expiresAtRaw) : NaN;
  // Cookie thời hạn (không httpOnly) cho biết access token còn sống hay không mà không cần
  // query DB — đây chỉ là gợi ý hiệu năng (có thể bị giả mạo/lệch giờ client), route/trang
  // phía sau vẫn tự verify DB thật qua session-guard.ts nên không phải lỗ hổng bảo mật. Chỉ
  // khi thiếu/hỏng cookie này hoặc nó báo đã hết hạn, Proxy mới query DB để xác nhận chắc chắn
  // (và refresh nếu cần) — trường hợp phổ biến (đang hoạt động, token còn hạn) bỏ qua được
  // round-trip DB này ở mọi request.
  if (sessionToken && Number.isFinite(expiresAt) && expiresAt > Date.now()) return next();
  if (sessionToken) {
    const doctor = await getAuthenticatedDoctor(getPrismaClient(), sessionToken);
    if (doctor) return next();
  }

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return next();

  const result = await refreshSession(getPrismaClient(), refreshToken);
  if (!result) return next();

  // Ghi token mới vào cookie của chính request đang forward tiếp, không chỉ response trả về
  // trình duyệt — nếu không, trang/API phía sau (Server Component, route handler) vẫn đọc
  // được cookie session CŨ (đã hết hạn) trong chính request này và vẫn đá về /login ngay.
  const requestHeaders = new Headers(forwardedHeaders);
  requestHeaders.set("cookie", [`${SESSION_COOKIE}=${result.token}`, `${REFRESH_COOKIE}=${result.refreshToken}`].join("; "));
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(SESSION_COOKIE, result.token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 900 });
  response.cookies.set(REFRESH_COOKIE, result.refreshToken, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 604800 });
  response.cookies.set(ACCESS_EXPIRES_COOKIE, String(result.expiresAt.getTime()), { sameSite: "lax", secure, path: "/", maxAge: 900 });
  return response;
}
