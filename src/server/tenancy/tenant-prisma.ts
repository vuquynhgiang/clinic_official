import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";
import { requireTenantId } from "./tenant-context";

/**
 * Client Prisma dùng chung cho mọi tenant (chế độ `TENANCY_MODE=shared`): MỘT pool, số kết nối không phụ thuộc số tenant.
 * Mỗi thao tác chạy trong một transaction bắt đầu bằng `app_begin(tenant)` (xóa cấu hình phiên còn sót rồi đặt `app.tenant_id`
 * cục bộ transaction), nên policy RLS luôn biết tenant và không có trạng thái phiên nào rò qua pool (tương thích PgBouncer
 * chế độ transaction). Tenant lấy từ `requireTenantId()` NGAY LÚC GỌI vì Prisma chạy truy vấn ngoài ngữ cảnh AsyncLocalStorage.
 * Lưu ý: ứng dụng phải kết nối bằng vai trò không phải chủ bảng và không BYPASSRLS (xem prisma/tenancy/enable-rls.sql).
 */
type AnyFn = (...args: unknown[]) => unknown;
/** Model dùng chung (không có tenant_id, không RLS): truy cập được cả khi chưa biết tenant (tra tenant theo tên miền, danh mục). */
const GLOBAL_MODELS = new Set(["tenant", "tenantDomain", "province", "ward", "icd10Chapter", "icd10Code", "nationalDrug", "nationalDrugSyncState"]);
const RAW = Symbol("rawPrismaPromise");
const RAW_METHODS = new Set(["$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe"]);

export type TenantPrisma = { client: PrismaClient; close: () => Promise<void> };

export function createTenantPrisma(connectionString: string, maxConnections = 10): TenantPrisma {
  const pool = new Pool({ connectionString, max: maxConnections });
  const base = new PrismaClient({ adapter: new PrismaPg(pool) });
  const baseRecord = base as unknown as Record<string | symbol, unknown>;

  const beginTenant = (tenantId: string) => base.$queryRaw`SELECT app_begin(${tenantId}::uuid)`;
  const inTenantBatch = async (run: () => unknown, tenantId = requireTenantId()) => {
    const [, result] = await base.$transaction([beginTenant(tenantId), run() as never]);
    return result;
  };

  /**
   * Kết quả trả về là thenable "lười": chỉ chạy khi được await. Giữ được `raw()` (PrismaPromise gốc) để `$transaction([...])` dạng mảng
   * gộp được vào MỘT transaction cùng `app_begin`.
   */
  const lazy = (make: () => unknown) => {
    const tenantId = requireTenantId(); // lấy ngay lúc gọi, không đợi tới lúc await
    let promise: Promise<unknown> | undefined;
    const run = () => (promise ??= inTenantBatch(make, tenantId));
    return {
      [RAW]: make,
      then: (onFulfilled?: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) => run().then(onFulfilled, onRejected),
      catch: (onRejected?: (reason: unknown) => unknown) => run().catch(onRejected),
      finally: (onFinally?: () => void) => run().finally(onFinally),
    };
  };

  const modelProxy = (model: string) =>
    new Proxy({}, {
      get: (_target, operation: string) => (...args: unknown[]) =>
        lazy(() => ((baseRecord[model] as Record<string, AnyFn>)[operation])(...args)),
    });

  const client = new Proxy(base, {
    get: (_target, prop) => {
      if (prop === "$transaction") {
        return (arg: unknown, options?: unknown) => {
          const tenantId = requireTenantId();
          if (Array.isArray(arg)) {
            const raw = arg.map((item) => (item && typeof item === "object" && RAW in item ? (item as { [RAW]: () => unknown })[RAW]() : item));
            return base.$transaction([beginTenant(tenantId), ...raw] as never, options as never).then((results) => (results as unknown[]).slice(1));
          }
          if (typeof arg !== "function") throw new Error("$transaction nhận callback hoặc mảng thao tác.");
          return base.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT app_begin(${tenantId}::uuid)`;
            return (arg as (transaction: unknown) => unknown)(tx);
          }, options as never);
        };
      }
      if (typeof prop === "string" && RAW_METHODS.has(prop)) {
        return (...args: unknown[]) => lazy(() => (baseRecord[prop] as AnyFn).apply(base, args));
      }
      if (typeof prop === "string" && GLOBAL_MODELS.has(prop)) return baseRecord[prop];
      if (typeof prop === "string" && !prop.startsWith("$") && !prop.startsWith("_")) {
        requireTenantId();
        return modelProxy(prop);
      }
      const value = baseRecord[prop];
      return typeof value === "function" ? (value as AnyFn).bind(base) : value;
    },
  }) as unknown as PrismaClient;

  return {
    client,
    close: async () => {
      await base.$disconnect();
      await pool.end();
    },
  };
}
