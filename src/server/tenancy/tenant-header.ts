import { createHmac, timingSafeEqual } from "node:crypto";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Proxy xác định tenant từ host rồi chuyển cho route/trang qua header `x-tenant-ctx` = `<tenantId>.<chữ ký HMAC>`.
 * Chữ ký ngăn client tự đặt header để chọn tenant khác nếu một đường nào đó đi vòng qua proxy.
 * Bí mật: TENANT_HEADER_SECRET, hoặc suy từ TENANT_CONFIG_KEY.
 */
export const TENANT_HEADER = "x-tenant-ctx";

function secret(env: Record<string, string | undefined> = process.env): string {
  const value = env.TENANT_HEADER_SECRET?.trim() || env.TENANT_CONFIG_KEY?.trim();
  if (!value) throw new Error("Thiếu TENANT_HEADER_SECRET (hoặc TENANT_CONFIG_KEY) cho chế độ nhiều tenant.");
  return value;
}
const sign = (tenantId: string, env?: Record<string, string | undefined>) => createHmac("sha256", secret(env)).update(`tenant:${tenantId}`).digest("base64url");

export function signTenantHeader(tenantId: string, env?: Record<string, string | undefined>): string {
  return `${tenantId}.${sign(tenantId, env)}`;
}

/** Trả tenantId nếu header hợp lệ, ngược lại null. */
export function verifyTenantHeader(value: string | null | undefined, env?: Record<string, string | undefined>): string | null {
  if (!value) return null;
  const [tenantId, signature, extra] = value.split(".");
  if (extra !== undefined || !tenantId || !signature || !UUID.test(tenantId)) return null;
  const expected = Buffer.from(sign(tenantId, env));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? tenantId : null;
}
