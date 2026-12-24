import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/prisma";

const CACHE_MS = 60_000;

/**
 * Trạng thái phục vụ của tenant do Ecosystem đẩy sang (`POST /status`, ADR D48 của EcosystemClinic):
 * ACTIVE dùng đầy đủ; SUSPENDED vẫn vào được nhưng chỉ xem; ARCHIVED (hoặc giá trị lạ) không phục vụ.
 */
export type ServingStatus = "ACTIVE" | "SUSPENDED";
export const SERVING_STATUSES: ReadonlySet<string> = new Set<ServingStatus>(["ACTIVE", "SUSPENDED"]);
export type ResolvedTenant = { tenantId: string; status: ServingStatus };

const cache = new Map<string, { at: number; tenant: ResolvedTenant | null }>();

/** Chuẩn hóa host của yêu cầu: bỏ cổng, viết thường, bỏ dấu chấm cuối. */
export function normalizeHost(rawHost: string | null | undefined): string | null {
  if (!rawHost) return null;
  const host = rawHost.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host) ? host : null;
}

/** Tenant còn phục vụ (ACTIVE hoặc SUSPENDED) sở hữu host này, kèm trạng thái; host lạ hoặc tenant đã lưu trữ thì null (404). */
export async function resolveTenant(rawHost: string | null | undefined, prisma: PrismaClient = getPrismaClient(), now = Date.now()): Promise<ResolvedTenant | null> {
  const host = normalizeHost(rawHost);
  if (!host) return null;
  const hit = cache.get(host);
  if (hit && now - hit.at < CACHE_MS) return hit.tenant;
  const row = await prisma.tenantDomain.findUnique({ where: { host }, include: { tenant: { select: { status: true } } } });
  const tenant = row && SERVING_STATUSES.has(row.tenant.status) ? { tenantId: row.tenantId, status: row.tenant.status as ServingStatus } : null;
  cache.set(host, { at: now, tenant });
  return tenant;
}

/** Như `resolveTenant` nhưng chỉ trả mã tenant. */
export async function resolveTenantByHost(rawHost: string | null | undefined, prisma: PrismaClient = getPrismaClient(), now = Date.now()): Promise<string | null> {
  return (await resolveTenant(rawHost, prisma, now))?.tenantId ?? null;
}

export const clearTenantResolutionCache = (): void => { cache.clear(); };

/**
 * Tên đăng nhập có dạng `tên@tên-miền-của-tenant`. Cắt phần `@tên-miền` nếu nó khớp một tên miền của tenant này;
 * phần sau @ không khớp thì giữ nguyên (sẽ không khớp tài khoản nào). Tên đăng nhập trần (không @) vẫn dùng được trên đúng tên miền.
 */
export async function normalizeLoginUsername(username: string, tenantId: string, prisma: PrismaClient = getPrismaClient()): Promise<string> {
  const at = username.lastIndexOf("@");
  if (at <= 0) return username;
  const suffix = normalizeHost(username.slice(at + 1));
  if (!suffix) return username;
  // `tên@slug` (không có dấu chấm): slug là nhãn đầu của một tên miền thuộc tenant hiện tại, ví dụ `bs@pk-a` ở `pk-a.thclinic.vn`.
  if (!suffix.includes(".")) {
    const bySlug = await prisma.tenantDomain.findFirst({ where: { host: { startsWith: `${suffix}.` }, tenantId }, select: { host: true } });
    return bySlug ? username.slice(0, at) : username;
  }
  const owned = await prisma.tenantDomain.findUnique({ where: { host: suffix }, select: { tenantId: true } });
  return owned?.tenantId === tenantId ? username.slice(0, at) : username;
}
