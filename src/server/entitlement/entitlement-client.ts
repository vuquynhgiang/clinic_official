import { z } from "zod";
import { tenantEnv } from "@/server/tenancy/tenant-config";
import { currentTenantId } from "@/server/tenancy/tenant-context";

export const SUBSCRIPTION_STATUSES = ["TRIAL", "ACTIVE", "GRACE_PERIOD", "SUSPENDED", "ARCHIVED"] as const;

/** Hợp đồng `GET /entitlement` của EcosystemClinic (xem _bmad-output/planning-artifacts/ecosystem-integration-giai-doan-1.md). */
export const EntitlementSchema = z.object({
  tenantId: z.string().uuid(),
  businessType: z.enum(["CLINIC", "PHARMACY"]),
  status: z.enum(SUBSCRIPTION_STATUSES).nullable(),
  /** Ngày lịch YYYY-MM-DD; chỉ để hiển thị, không dùng để tự suy ra trạng thái. */
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  flags: z.record(z.string(), z.boolean()),
  quotas: z.record(z.string(), z.number()),
  issuedAt: z.string(),
  ttlSeconds: z.number().int().positive(),
});
export type Entitlement = z.infer<typeof EntitlementSchema>;

/**
 * - `disabled`: chưa cấu hình Ecosystem, TH Clinic chạy độc lập như cũ.
 * - `live`: vừa lấy mới (hoặc còn trong TTL).
 * - `stale`: không gọi được nên dùng bản gần nhất đã biết, kể cả khi quá TTL (không tự khóa phòng khám).
 * - `unknown`: chưa từng lấy được bản nào; coi như không hạn chế nhưng phải có cảnh báo vận hành.
 */
export type EntitlementState =
  | { source: "disabled"; entitlement: null }
  | { source: "live" | "stale"; entitlement: Entitlement; fetchedAt: Date }
  | { source: "unknown"; entitlement: null };

export type EntitlementClientOptions = {
  baseUrl: string;
  serviceKey: string;
  fetchFn?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 5_000;
/** Sau một lần lỗi, không gọi lại trong khoảng này để trang không phải chờ timeout mỗi lần khi Ecosystem đang chết. */
const FAILURE_BACKOFF_MS = 30_000;

export function createEntitlementClient(options: EntitlementClientOptions) {
  const { baseUrl, serviceKey, fetchFn = fetch, now = () => new Date(), timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  let cached: { entitlement: Entitlement; fetchedAt: Date } | null = null;
  let inFlight: Promise<EntitlementState> | null = null;
  let lastFailureAt: Date | null = null;

  async function fetchFresh(): Promise<Entitlement> {
    const response = await fetchFn(new URL("/entitlement", baseUrl), {
      headers: { "x-service-key": serviceKey },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`ecosystem_entitlement_http_${response.status}`);
    return EntitlementSchema.parse(await response.json());
  }

  async function refresh(): Promise<EntitlementState> {
    try {
      const entitlement = await fetchFresh();
      cached = { entitlement, fetchedAt: now() };
      lastFailureAt = null;
      return { source: "live", entitlement, fetchedAt: cached.fetchedAt };
    } catch (error) {
      lastFailureAt = now();
      // Không log khóa dịch vụ; chỉ log tên lỗi để vận hành biết Ecosystem đang không với tới được.
      console.error("ecosystem_entitlement_unavailable", { errorName: error instanceof Error ? error.name : "UnknownError", errorMessage: error instanceof Error ? error.message : undefined, hasLastKnown: cached !== null });
      return cached ? { source: "stale", entitlement: cached.entitlement, fetchedAt: cached.fetchedAt } : { source: "unknown", entitlement: null };
    }
  }

  return {
    async get(): Promise<EntitlementState> {
      if (cached && now().getTime() - cached.fetchedAt.getTime() < cached.entitlement.ttlSeconds * 1000) {
        return { source: "live", entitlement: cached.entitlement, fetchedAt: cached.fetchedAt };
      }
      if (lastFailureAt && now().getTime() - lastFailureAt.getTime() < FAILURE_BACKOFF_MS) {
        return cached ? { source: "stale", entitlement: cached.entitlement, fetchedAt: cached.fetchedAt } : { source: "unknown", entitlement: null };
      }
      inFlight ??= refresh().finally(() => { inFlight = null; });
      return inFlight;
    },
  };
}
export type EntitlementClient = ReturnType<typeof createEntitlementClient>;

/** Một client mỗi tenant (mỗi tenant có khóa dịch vụ và bộ nhớ đệm gói riêng); database riêng chỉ có khóa "default". */
const clients = new Map<string, EntitlementClient | null>();

/** Client theo biến môi trường; `null` nghĩa là chưa cấu hình (ECOSYSTEM_URL hoặc ECOSYSTEM_SERVICE_KEY trống). */
export function getEntitlementClient(env: NodeJS.ProcessEnv = tenantEnv()): EntitlementClient | null {
  const scope = currentTenantId() ?? "default";
  if (clients.has(scope)) return clients.get(scope) ?? null;
  const baseUrl = env.ECOSYSTEM_URL?.trim();
  const serviceKey = env.ECOSYSTEM_SERVICE_KEY?.trim();
  const client = baseUrl && serviceKey ? createEntitlementClient({ baseUrl, serviceKey }) : null;
  clients.set(scope, client);
  return client;
}

export async function getEntitlementState(): Promise<EntitlementState> {
  const client = getEntitlementClient();
  return client ? client.get() : { source: "disabled", entitlement: null };
}
