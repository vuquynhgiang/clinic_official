import type { KeyValueStore } from "./kv";
import { isRxActive, type PrescriptionItem } from "./records";

/** Trạng thái dùng thuốc của một toa: đang dùng, đã dùng xong (hết số ngày), hoặc bệnh nhân tự báo dừng dùng. null: toa không có số ngày rõ ràng (chỉ dùng khi cần) nên không kết luận. */
export type RxStatus = "ACTIVE" | "DONE" | "STOPPED";

export const RX_STATUS_LABEL: Record<RxStatus, string> = { ACTIVE: "Đang dùng", DONE: "Đã dùng xong", STOPPED: "Dừng dùng" };

const hasCourse = (item: PrescriptionItem) => item.payload.lines.some((line) => !line.asNeeded && (line.days ?? 0) > 0);

/** Dừng dùng do bệnh nhân báo luôn thắng; còn lại tính từ ngày kê toa và số ngày dùng. */
export function rxStatus(item: PrescriptionItem, now: Date, stopped: boolean): RxStatus | null {
  if (stopped) return "STOPPED";
  if (!hasCourse(item)) return null;
  return isRxActive(item, now) ? "ACTIVE" : "DONE";
}

const stoppedKey = (id: string) => `thhealth.rx-stopped.${id}`;

/** "Dừng dùng" chỉ lưu trên máy này (như lịch nhắc), không đồng bộ lên phòng khám hay máy khác. */
export const setStopped = (store: KeyValueStore, id: string, stopped: boolean) => (stopped ? store.set(stoppedKey(id), new Date().toISOString()) : store.remove(stoppedKey(id)));
export async function loadStopped(store: KeyValueStore, ids: string[]): Promise<Set<string>> {
  const flags = await Promise.all(ids.map(async (id) => [id, (await store.get(stoppedKey(id))) !== null] as const));
  return new Set(flags.filter(([, on]) => on).map(([id]) => id));
}
