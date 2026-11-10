/** Thứ tự một cột phòng chờ: ticket đã được kéo thả (có `position`) lên trước theo vị trí, chưa xếp thì sau, theo số thứ tự. */
export function sortColumn<T extends { position: number | null; number: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.position ?? Number.POSITIVE_INFINITY) - (b.position ?? Number.POSITIVE_INFINITY) || a.number - b.number);
}

/** Đặt lại `position` 1..n theo thứ tự id mới (dùng cập nhật tức thì trên màn hình trước khi server trả về). */
export function applyOrder<T extends { id: string; position: number | null }>(items: readonly T[], orderedIds: readonly string[]): T[] {
  const index = new Map(orderedIds.map((id, i) => [id, i + 1]));
  return items.map((item) => (index.has(item.id) ? { ...item, position: index.get(item.id)! } : item));
}
