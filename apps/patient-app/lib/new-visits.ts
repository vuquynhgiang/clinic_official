import type { KeyValueStore } from "./kv";
import { clinicLabel, type VisitItem } from "./records";

/** Lần khám mới phòng khám vừa hoàn thành mà bệnh nhân chưa xem; đủ thông tin để hiện trên chuông và thông báo. */
export type NewVisit = { id: string; visitCode: string | null; clinicName: string | null; visitDate: string };
/** `seen`: các lần khám đã xem hoặc đã có từ trước; `notified`: các lần khám đã hiện thông báo (để không báo lặp khi tải lại). */
export type VisitState = { seen: string[]; notified: string[] };

const MAX_IDS = 2000;
const key = (profileId: string) => `thhealth.visits-seen.${profileId}`;

export async function loadVisitState(store: KeyValueStore, profileId: string): Promise<VisitState | null> {
  try {
    const parsed = JSON.parse((await store.get(key(profileId))) ?? "null") as Partial<VisitState> | null;
    const strings = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : null);
    const seen = strings(parsed?.seen);
    const notified = strings(parsed?.notified);
    return seen && notified ? { seen, notified } : null;
  } catch { return null; }
}
export const saveVisitState = (store: KeyValueStore, profileId: string, state: VisitState) => store.set(key(profileId), JSON.stringify({ seen: state.seen.slice(-MAX_IDS), notified: state.notified.slice(-MAX_IDS) }));

const toNewVisit = (item: VisitItem): NewVisit => ({ id: item.id, visitCode: item.payload.visitCode, clinicName: clinicLabel(item.clinicName, item.payload.clinicName), visitDate: item.payload.visitDate });

/**
 * So các lần khám hiện có với trạng thái đã lưu. Lần đầu tiên (chưa có trạng thái) chỉ ghi mốc: các lần khám có sẵn không bị coi là mới.
 * `fresh` là các lần khám chưa xem (hiện trên chuông); `toNotify` là phần chưa từng báo, `next` là trạng thái mới cần lưu.
 */
export function detectNewVisits(visits: VisitItem[], state: VisitState | null): { fresh: NewVisit[]; toNotify: NewVisit[]; next: VisitState } {
  const ids = visits.map((visit) => visit.id);
  if (!state) return { fresh: [], toNotify: [], next: { seen: ids, notified: ids } };
  const seen = new Set(state.seen);
  const notified = new Set(state.notified);
  const fresh = visits.filter((visit) => !seen.has(visit.id)).map(toNewVisit);
  const toNotify = fresh.filter((visit) => !notified.has(visit.id));
  return { fresh, toNotify, next: { seen: state.seen, notified: [...state.notified, ...toNotify.map((visit) => visit.id)] } };
}

/** Mọi thay đổi trạng thái đi qua một hàng đợi theo hồ sơ, để tải lại tổng quan và thao tác "đã xem" chạy chồng nhau không ghi đè lên nhau. */
const queues = new Map<string, Promise<unknown>>();
async function updateVisitState<T>(store: KeyValueStore, profileId: string, change: (state: VisitState | null) => { state: VisitState | null; result: T }): Promise<T> {
  const run = (queues.get(profileId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const { state, result } = change(await loadVisitState(store, profileId));
    if (state) await saveVisitState(store, profileId, state);
    return result;
  });
  queues.set(profileId, run);
  return run;
}

/** Đối chiếu các lần khám hiện có với trạng thái đã lưu (lần đầu thì ghi mốc); trả về các phiếu mới và phần chưa từng báo. Chưa đánh dấu "đã báo": việc đó chỉ làm sau khi thông báo thật sự được gửi. */
export const reconcileVisits = (store: KeyValueStore, profileId: string, visits: VisitItem[]) =>
  updateVisitState(store, profileId, (state) => { const { fresh, toNotify, next } = detectNewVisits(visits, state); return { state: state ? null : next, result: { fresh, toNotify } }; });

/** Ghi nhận các phiếu đã được báo (hoặc cố ý không báo vì thông báo đang tắt) để không báo lặp. */
export const markNotified = (store: KeyValueStore, profileId: string, ids: string[]) =>
  updateVisitState(store, profileId, (state) => ({ state: state ? { ...state, notified: [...state.notified, ...ids.filter((id) => !state.notified.includes(id))] } : null, result: undefined }));

/** Bệnh nhân đã mở lần khám này: bỏ khỏi danh sách "mới". Chưa có mốc thì không làm gì (lần tải đầu sẽ ghi mốc gồm cả phiếu này). */
export const markVisitSeen = (store: KeyValueStore, profileId: string, visitId: string) =>
  updateVisitState(store, profileId, (state) => ({ state: state && !state.seen.includes(visitId) ? { seen: [...state.seen, visitId], notified: state.notified.includes(visitId) ? state.notified : [...state.notified, visitId] } : null, result: undefined }));
