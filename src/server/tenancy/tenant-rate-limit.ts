/**
 * Giới hạn số lượt gọi API mỗi phút THEO TENANT (cửa sổ cố định, trong bộ nhớ tiến trình): một tenant tăng tải hoặc bị lạm dụng không
 * làm nghẽn các tenant còn lại dùng chung pool kết nối. Với nhiều instance, mỗi instance đếm riêng (giới hạn thực = giới hạn × số instance).
 * `TENANT_RATE_LIMIT_PER_MINUTE`: mặc định 3000; đặt 0 để tắt.
 */
const WINDOW_MS = 60_000;
const DEFAULT_LIMIT = 3000;
const windows = new Map<string, { startedAt: number; count: number }>();

export function tenantRateLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.TENANT_RATE_LIMIT_PER_MINUTE?.trim();
  if (raw === undefined || raw === "") return DEFAULT_LIMIT;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_LIMIT;
}

/** true nếu còn lượt; false nếu tenant đã vượt giới hạn trong cửa sổ hiện tại. `retryAfterSeconds` cho header Retry-After. */
export function takeTenantSlot(tenantId: string, limit: number, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
  if (limit <= 0) return { allowed: true, retryAfterSeconds: 0 };
  let window = windows.get(tenantId);
  if (!window || now - window.startedAt >= WINDOW_MS) {
    window = { startedAt: now, count: 0 };
    windows.set(tenantId, window);
  }
  window.count += 1;
  return { allowed: window.count <= limit, retryAfterSeconds: Math.max(1, Math.ceil((window.startedAt + WINDOW_MS - now) / 1000)) };
}

export const resetTenantRateLimits = (): void => { windows.clear(); };
