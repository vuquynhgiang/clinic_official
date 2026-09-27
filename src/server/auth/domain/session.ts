import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "thclinic_session";
export const REFRESH_COOKIE = "thclinic_refresh";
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
