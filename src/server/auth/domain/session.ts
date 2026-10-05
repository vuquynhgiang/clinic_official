import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "thclinic_session";
export const REFRESH_COOKIE = "thclinic_refresh";
// Cookie phụ không httpOnly, chỉ chứa epoch ms hết hạn của access token — cho phép proxy.ts
// đọc trực tiếp từ cookie để biết "còn hạn hay không" mà không cần query DB mỗi request. Đây
// chỉ là gợi ý tối ưu hiệu năng, không phải nguồn sự thật: nếu cookie bị sửa/giả mạo để trông
// như còn hạn, session-guard.ts (verify DB thật) vẫn chặn request ở route/trang phía sau.
export const ACCESS_EXPIRES_COOKIE = "thclinic_access_exp";
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Kept for compatibility with existing callers/tests. */
export const SESSION_IDLE_TIMEOUT_MS = ACCESS_TOKEN_TTL_MS;

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionExpiry(now: Date): Date {
  return new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);
}

export function refreshExpiry(now: Date): Date {
  return new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
}
