import { AsyncLocalStorage } from "node:async_hooks";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { TENANT_HEADER, verifyTenantHeader } from "./tenant-header";

/**
 * Ngữ cảnh tenant của yêu cầu đang chạy. Chỉ dùng để CHỌN tenant lúc gọi vào lớp truy cập CSDL (`tenant-prisma.ts`):
 * Prisma chạy truy vấn ngoài ngữ cảnh này nên không được đọc nó muộn hơn thời điểm gọi.
 */
export type TenantRuntimeConfig = {
  /** Khóa dịch vụ Ecosystem của tenant (đã giải mã); thiếu thì tính năng nối Ecosystem tắt, không dùng khóa của tenant khác. */
  ecosystemServiceKey?: string;
  patientApiUrl?: string;
  assistantEnabled?: boolean;
  /** Tiền tố đường dẫn kho tệp của tenant. */
  storagePrefix: string;
};

/**
 * MỘT kho ngữ cảnh cho cả tiến trình. Next đóng gói proxy và các route thành nhiều bundle, mỗi bundle có bản sao riêng của
 * module này; Prisma client lại là singleton dùng chung (globalThis). Nếu mỗi bundle có kho riêng, client do bundle route tạo
 * trước sẽ không thấy tenant mà proxy đặt (vd khi proxy làm mới phiên) và mọi truy cập báo "ngoài ngữ cảnh tenant".
 */
type TenantStore = AsyncLocalStorage<{ tenantId: string; config?: TenantRuntimeConfig }>;
const storage: TenantStore = ((globalThis as unknown as { thClinicTenantStorage?: TenantStore }).thClinicTenantStorage ??= new AsyncLocalStorage());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTenantId(value: string): boolean {
  return UUID.test(value);
}

export function runWithTenant<T>(tenantId: string, fn: () => T, config?: TenantRuntimeConfig): T {
  if (!isTenantId(tenantId)) {
    throw new Error("tenantId phải là UUID.");
  }
  return storage.run({ tenantId, config }, fn);
}

/**
 * Route handler và trang của Next chạy ngoài ngữ cảnh AsyncLocalStorage mà proxy đã đặt, nên ở chế độ nhiều tenant tenant của yêu cầu
 * đến từ header đã ký `x-tenant-ctx` do proxy gắn (đọc đồng bộ từ kho request của Next). Dùng API nội bộ của Next:
 * nếu đổi phiên bản Next mà hàm này hỏng, test chế độ nhiều tenant trên máy thật (docs/data-model.md) sẽ lộ ngay vì mọi truy cập báo
 * "ngoài ngữ cảnh tenant" chứ không im lặng đọc nhầm dữ liệu.
 */
function tenantFromRequestHeader(): string | null {
  if (process.env.TENANCY_MODE !== "shared") return null;
  const store = workUnitAsyncStorage.getStore();
  if (!store || store.type !== "request") return null;
  return verifyTenantHeader(store.headers.get(TENANT_HEADER));
}

/** Cấu hình tenant đã nạp, dùng chung giữa các bundle của Next (proxy nạp, route đọc). */
const registry = ((globalThis as unknown as { thClinicTenantConfigs?: Map<string, TenantRuntimeConfig> }).thClinicTenantConfigs ??= new Map());
export const registerTenantConfig = (tenantId: string, config: TenantRuntimeConfig): void => { registry.set(tenantId, config); };

/** Cấu hình chạy của tenant hiện tại; `undefined` khi ở database riêng (đọc biến môi trường như cũ) hoặc chưa nạp cấu hình. */
export const currentTenantConfig = (): TenantRuntimeConfig | undefined => {
  const store = storage.getStore();
  if (store?.config) return store.config;
  const tenantId = store?.tenantId ?? tenantFromRequestHeader();
  return tenantId ? registry.get(tenantId) : undefined;
};

export function currentTenantId(): string | null {
  return storage.getStore()?.tenantId ?? tenantFromRequestHeader();
}

export function requireTenantId(): string {
  const tenantId = currentTenantId();
  if (!tenantId) {
    throw new Error("Truy cập CSDL ngoài ngữ cảnh tenant.");
  }
  return tenantId;
}

/**
 * CHỈ DÙNG CHO TEST (chạy bộ test cũ ở chế độ nhiều tenant): đặt tenant cho phần còn lại của chuỗi bất đồng bộ hiện tại.
 * Mã sản phẩm phải dùng `runWithTenant` / `withTenant`.
 */
export function enterTenantForTests(tenantId: string, config?: TenantRuntimeConfig): void {
  if (!isTenantId(tenantId)) throw new Error("tenantId phải là UUID.");
  storage.enterWith({ tenantId, config });
}
