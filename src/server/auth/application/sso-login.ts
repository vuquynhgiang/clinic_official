import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { assertWithinQuota } from "@/server/accounts/application/account-service";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { ecosystemPortalLink } from "@/server/entitlement/portal-url";
import { tenantEnv } from "@/server/tenancy/tenant-config";
import { ASSIGNABLE_ROLES } from "@/shared/ecosystem-roles";
import { hashPassword } from "../domain/password";
import { startSession } from "./auth-service";

/**
 * Đăng nhập một lần (SSO) từ Ecosystem vào phòng khám này, theo khuôn OAuth 2.0 Authorization Code.
 * Thiết kế: _bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md (bước 4).
 *
 * Ecosystem xác thực người dùng và cấp một mã dùng một lần; ở đây đổi mã đó (máy chủ tới máy chủ, bằng khóa dịch vụ của chính
 * phòng khám) lấy thành viên đã đăng nhập, rồi tạo phiên qua `startSession` như đăng nhập bằng mật khẩu.
 */

export const SSO_STATE_COOKIE = "thclinic_sso_state";
export const SSO_CALLBACK_PATH = "/api/auth/sso/callback";

/** Thành viên Ecosystem đã đăng nhập, do `POST /sso/token` trả về. */
export type SsoIdentity = { tenant_user_id: string; tenant_id: string; email: string; is_owner: boolean; roles: string[] };

/** Lý do thất bại, dùng làm mã hiển thị ở trang đăng nhập (không lộ chi tiết). */
export type SsoFailure = "not_configured" | "unavailable" | "denied" | "locked" | "quota";
export class SsoLoginError extends Error {
  constructor(readonly reason: SsoFailure) {
    super(`sso_${reason}`);
    this.name = "SsoLoginError";
  }
}

/** Cấu hình SSO của phòng khám hiện tại; `null` khi chưa nối Ecosystem (nút đăng nhập hệ thống bị ẩn). */
export function ssoConfig(env: NodeJS.ProcessEnv = tenantEnv()): { apiUrl: string; webUrl: string; serviceKey: string } | null {
  const apiUrl = env.ECOSYSTEM_URL?.trim().replace(/\/+$/, "");
  const webUrl = ecosystemPortalLink("", env)?.replace(/\/+$/, "");
  const serviceKey = env.ECOSYSTEM_SERVICE_KEY?.trim();
  return apiUrl && webUrl && serviceKey ? { apiUrl, webUrl, serviceKey } : null;
}

/**
 * Đổi mã lấy thành viên đã đăng nhập. Ecosystem từ chối (mã sai, đã dùng, hết hạn, của phòng khám khác, PKCE sai) thì báo `denied`.
 * `codeVerifier`: PKCE của app mobile (mã được cấp kèm `code_challenge`).
 */
export async function redeemSsoCode(code: string, redirectUri: string, fetchFn: typeof fetch = fetch, codeVerifier?: string): Promise<SsoIdentity> {
  const cfg = ssoConfig();
  if (!cfg) throw new SsoLoginError("not_configured");
  let response: Response;
  try {
    response = await fetchFn(`${cfg.apiUrl}/sso/token`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": cfg.serviceKey },
      body: JSON.stringify({ code, redirect_uri: redirectUri, ...(codeVerifier ? { code_verifier: codeVerifier } : {}) }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new SsoLoginError("unavailable");
  }
  if (response.status === 401 || response.status === 400) throw new SsoLoginError("denied");
  if (!response.ok) throw new SsoLoginError("unavailable");
  return (await response.json()) as SsoIdentity;
}

const USERNAME_MAX = 100;

/** Tên đăng nhập cho tài khoản tạo lúc vào lần đầu: phần trước @ của email (chỉ a-z 0-9 . _ -), trùng thì thêm số. */
async function freeUsername(prisma: PrismaClient, email: string): Promise<string> {
  const local = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "");
  const base = (local.length >= 3 ? local : "nhanvien").slice(0, USERNAME_MAX - 4);
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!(await prisma.doctorAccount.findFirst({ where: { username: candidate }, select: { id: true } }))) return candidate;
  }
  throw new SsoLoginError("unavailable");
}

const assignable = (roles: string[]) => roles.filter((role) => (ASSIGNABLE_ROLES as readonly string[]).includes(role));

/**
 * Hoàn tất đăng nhập: thành viên phải thuộc ĐÚNG phòng khám này (so với entitlement); tài khoản liên kết (`externalSubject`)
 * chưa có thì tạo mới (tính hạn ngạch `max_users`, không có mật khẩu dùng được cho đến khi chủ phòng khám đặt), đã khóa thì từ chối.
 * Vai trò và cờ chủ lấy theo Ecosystem như đồng bộ thường.
 */
export async function completeSsoLogin(
  prisma: PrismaClient,
  identity: SsoIdentity,
  state: EntitlementState,
  now: () => Date = () => new Date(),
) {
  if (!state.entitlement || state.entitlement.tenantId !== identity.tenant_id) {
    await prisma.auditEvent.create({ data: { action: "AUTH_SSO_REJECTED", objectType: "DoctorAccount", metadata: { reason: state.entitlement ? "other_clinic" : "no_entitlement" } } });
    throw new SsoLoginError(state.entitlement ? "denied" : "unavailable");
  }
  const roles = assignable(identity.roles);
  let account = await prisma.doctorAccount.findFirst({ where: { externalSubject: identity.tenant_user_id } });
  if (!account) {
    try {
      await assertWithinQuota(prisma, state);
    } catch {
      await prisma.auditEvent.create({ data: { action: "AUTH_SSO_REJECTED", objectType: "DoctorAccount", metadata: { reason: "quota", externalSubject: identity.tenant_user_id } } });
      throw new SsoLoginError("quota");
    }
    const username = await freeUsername(prisma, identity.email);
    try {
      account = await prisma.doctorAccount.create({
        data: {
          username,
          displayName: identity.email,
          // Không ai biết mật khẩu này: tài khoản chỉ vào được bằng SSO cho đến khi chủ phòng khám đặt mật khẩu cục bộ.
          passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
          externalSubject: identity.tenant_user_id,
          roles,
          isOwner: identity.is_owner,
          rolesSyncedAt: now(),
        },
      });
    } catch (error) {
      // Hai lần vào đầu tiên chạy song song: lần sau dùng tài khoản lần trước vừa tạo.
      account = await prisma.doctorAccount.findFirst({ where: { externalSubject: identity.tenant_user_id } });
      if (!account) throw error;
    }
    await prisma.auditEvent.create({ data: { actorId: account.id, action: "account.create_by_sso", objectType: "DoctorAccount", objectId: account.id, metadata: { username: account.username, externalSubject: identity.tenant_user_id } } });
  } else if (!account.active) {
    await prisma.auditEvent.create({ data: { actorId: account.id, action: "AUTH_SSO_REJECTED", objectType: "DoctorAccount", objectId: account.id, metadata: { reason: "locked" } } });
    throw new SsoLoginError("locked");
  } else {
    account = await prisma.doctorAccount.update({ where: { id: account.id }, data: { roles, isOwner: identity.is_owner, rolesSyncedAt: now() } });
  }
  return startSession(prisma, account, { action: "AUTH_SSO_LOGIN_SUCCEEDED" }, now);
}

