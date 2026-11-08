const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

/** Giới hạn số lượt gọi mỗi phút theo người dùng (bộ nhớ tiến trình; đủ cho một phòng khám, đổi sang kho dùng chung nếu chạy nhiều instance). */
export function takeRateLimitSlot(key: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function resetRateLimits() { hits.clear(); }
