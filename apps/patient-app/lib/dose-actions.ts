import type { KeyValueStore } from "./kv";
import { loadSettings } from "./reminder-store";

/** Nút trên thông báo uống thuốc: "Đã uống" ghi nhận liều, "Nhắc lại" hẹn lại sau số phút bệnh nhân đã cấu hình. */
export const DOSE_CATEGORY = "dose";
export const ACTION_TAKEN = "taken";
export const ACTION_SNOOZE = "snooze";
export const SNOOZE_PREFIX = "snooze:";
const TAKEN_KEY = "thhealth.doses-taken";
const MAX_TAKEN = 200;

/** Dữ liệu đính kèm thông báo để xử lý nút bấm mà không cần tính lại lịch. */
export type DoseData = { noticeId: string; title: string; body: string };
export type TakenDose = { id: string; at: string };

export async function loadTaken(store: KeyValueStore): Promise<TakenDose[]> {
  try {
    const parsed = JSON.parse((await store.get(TAKEN_KEY)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is TakenDose => typeof item?.id === "string" && typeof item?.at === "string") : [];
  } catch { return []; }
}

/** Ghi nhận đã uống liều này (bấm lại cùng liều không ghi trùng); chỉ giữ các liều gần nhất. */
export async function markTaken(store: KeyValueStore, noticeId: string, now: Date) {
  const taken = await loadTaken(store);
  if (taken.some((item) => item.id === noticeId)) return;
  await store.set(TAKEN_KEY, JSON.stringify([...taken, { id: noticeId, at: now.toISOString() }].slice(-MAX_TAKEN)));
}

/** Đặt/bỏ dấu "đã uống" của một buổi (bệnh nhân tick tay trong tab Toa thuốc); cùng kho với nút "Đã uống" trên thông báo. */
export async function setTaken(store: KeyValueStore, noticeId: string, taken: boolean, now: Date) {
  if (taken) { await markTaken(store, noticeId, now); return; }
  await store.set(TAKEN_KEY, JSON.stringify((await loadTaken(store)).filter((item) => item.id !== noticeId)));
}

export const isDoseData = (value: unknown): value is DoseData => {
  const data = value as Partial<DoseData> | null;
  return !!data && typeof data.noticeId === "string" && typeof data.title === "string" && typeof data.body === "string";
};

/** Cổng tới hệ điều hành cho việc xử lý nút bấm (tách ra để kiểm thử). */
export type DoseActionDeps = {
  store: KeyValueStore;
  now: Date;
  schedule(args: { id: string; title: string; body: string; at: Date; data: DoseData }): Promise<void>;
  cancel(id: string): Promise<void>;
};

/** Xử lý một lần bấm nút; trả về việc đã làm (null nếu không phải nút của mình). */
export async function applyDoseAction(action: string, data: DoseData, deps: DoseActionDeps): Promise<"taken" | "snoozed" | null> {
  const snoozeId = `${SNOOZE_PREFIX}${data.noticeId}`;
  if (action === ACTION_TAKEN) {
    await markTaken(deps.store, data.noticeId, deps.now);
    await deps.cancel(snoozeId); // đã uống rồi thì không nhắc lại nữa
    return "taken";
  }
  if (action === ACTION_SNOOZE) {
    const { medication } = await loadSettings(deps.store);
    await deps.schedule({ id: snoozeId, title: data.title, body: data.body, at: new Date(deps.now.getTime() + medication.snoozeMinutes * 60_000), data });
    return "snoozed";
  }
  return null;
}
