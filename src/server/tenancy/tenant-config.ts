import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/prisma";
import { currentTenantConfig, registerTenantConfig, runWithTenant, type TenantRuntimeConfig } from "./tenant-context";
import { decryptSecret } from "./secret-box";
import { SERVING_STATUSES } from "./tenant-resolution";

/**
 * Cấu hình theo tenant. Ở database dùng chung, cấu hình nằm trong bảng `tenants`; mã gọi đọc qua `tenantEnv()` (cùng hình dạng
 * `process.env` nên các hàm đã nhận tham số `env` không phải đổi). Ở database riêng, `tenantEnv()` trả thẳng `process.env`.
 */
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; config: TenantRuntimeConfig }>();

export class TenantNotFoundError extends Error {
  constructor(tenantId: string) { super(`Không tìm thấy tenant còn phục vụ: ${tenantId}`); this.name = "TenantNotFoundError"; }
}

export async function loadTenantConfig(tenantId: string, prisma: PrismaClient = getPrismaClient(), now = Date.now()): Promise<TenantRuntimeConfig> {
  const hit = cache.get(tenantId);
  if (hit && now - hit.at < CACHE_MS) { registerTenantConfig(tenantId, hit.config); return hit.config; }
  const row = await prisma.tenant.findUnique({ where: { id: tenantId } });
  // Tenant tạm ngưng vẫn nạp cấu hình (chế độ chỉ xem chặn ghi ở proxy); tenant đã lưu trữ thì không (ADR D48).
  if (!row || !SERVING_STATUSES.has(row.status)) throw new TenantNotFoundError(tenantId);
  const config: TenantRuntimeConfig = {
    ecosystemServiceKey: row.ecosystemServiceKeyEnc ? decryptSecret(row.ecosystemServiceKeyEnc) : undefined,
    patientApiUrl: row.patientApiUrl ?? undefined,
    assistantEnabled: row.assistantEnabled ?? undefined,
    storagePrefix: row.storagePrefix,
  };
  cache.set(tenantId, { at: now, config });
  registerTenantConfig(tenantId, config);
  return config;
}

export const clearTenantConfigCache = (): void => { cache.clear(); };

/** Điểm vào của một yêu cầu ở database dùng chung: nạp cấu hình tenant rồi chạy `fn` trong ngữ cảnh tenant. */
export async function withTenant<T>(tenantId: string, fn: () => Promise<T>, prisma?: PrismaClient): Promise<T> {
  const config = await loadTenantConfig(tenantId, prisma);
  return runWithTenant(tenantId, fn, config);
}

/**
 * Biến môi trường hiệu lực cho tenant hiện tại. Có cấu hình tenant thì khóa dịch vụ Ecosystem CHỈ lấy từ cấu hình đó
 * (không bao giờ rơi về khóa chung trong môi trường, để không gọi Ecosystem bằng khóa của tenant khác).
 */
export function tenantEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const config = currentTenantConfig();
  if (!config) return env;
  const merged: NodeJS.ProcessEnv = { ...env, ECOSYSTEM_SERVICE_KEY: config.ecosystemServiceKey };
  if (config.patientApiUrl !== undefined) merged.PATIENT_API_URL = config.patientApiUrl;
  if (config.assistantEnabled !== undefined) merged.ASSISTANT_ENABLED = String(config.assistantEnabled);
  return merged;
}
