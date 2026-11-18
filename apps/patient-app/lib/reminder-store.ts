import type { KeyValueStore } from "./kv";
import { DEFAULT_REVISIT, DEFAULT_SETTINGS, DEFAULT_SNOOZE_MINUTES, isValidTime, MAX_REVISIT_DAYS, SNOOZE_OPTIONS, type PrescriptionPlan, type ReminderSettings, type SlotTimes } from "./reminders";

const SETTINGS_KEY = "thhealth.reminders";
const planKey = (prescriptionId: string) => `thhealth.reminder-plan.${prescriptionId}`;

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

type SavedSettings = {
  notifications?: boolean;
  medication?: { enabled?: boolean; times?: Partial<SlotTimes>; snoozeMinutes?: number };
  revisit?: boolean | { enabled?: boolean; daysBefore?: number; time?: string }; // cấu trúc cũ chỉ có cờ true/false
  times?: Partial<SlotTimes>; // cấu trúc cũ (cờ showMedicineNames cũ được bỏ qua vì thông báo luôn ghi tên thuốc)
};

/** Đọc cài đặt nhắc; giá trị hỏng hoặc thiếu rơi về mặc định từng phần để không bao giờ nhắc sai giờ. Đọc được cả cấu trúc cũ (một cờ revisit, giờ ở cấp ngoài). */
export async function loadSettings(store: KeyValueStore): Promise<ReminderSettings> {
  const saved = parse<SavedSettings>(await store.get(SETTINGS_KEY));
  const times = { ...DEFAULT_SETTINGS.medication.times } as SlotTimes;
  const savedTimes = saved?.medication?.times ?? saved?.times;
  for (const key of Object.keys(times) as Array<keyof SlotTimes>) { const value = savedTimes?.[key]; if (typeof value === "string" && isValidTime(value)) times[key] = value; }
  const savedRevisit = typeof saved?.revisit === "object" && saved.revisit !== null ? saved.revisit : null;
  const days = savedRevisit?.daysBefore;
  return {
    notifications: saved?.notifications !== false,
    medication: { enabled: saved?.medication?.enabled !== false, times, snoozeMinutes: (SNOOZE_OPTIONS as readonly number[]).includes(saved?.medication?.snoozeMinutes as number) ? (saved?.medication?.snoozeMinutes as number) : DEFAULT_SNOOZE_MINUTES },
    revisit: {
      enabled: savedRevisit ? savedRevisit.enabled !== false : saved?.revisit !== false,
      daysBefore: typeof days === "number" && Number.isInteger(days) && days >= 0 && days <= MAX_REVISIT_DAYS ? days : DEFAULT_REVISIT.daysBefore,
      time: typeof savedRevisit?.time === "string" && isValidTime(savedRevisit.time) ? savedRevisit.time : DEFAULT_REVISIT.time,
    },
  };
}
export const saveSettings = (store: KeyValueStore, settings: ReminderSettings) => store.set(SETTINGS_KEY, JSON.stringify(settings));

export async function loadPlan(store: KeyValueStore, prescriptionId: string): Promise<PrescriptionPlan | null> {
  const saved = parse<PrescriptionPlan>(await store.get(planKey(prescriptionId)));
  return saved && typeof saved.enabled === "boolean" && /^\d{4}-\d{2}-\d{2}$/.test(saved.startDate) ? saved : null;
}
export const savePlan = (store: KeyValueStore, prescriptionId: string, plan: PrescriptionPlan) => store.set(planKey(prescriptionId), JSON.stringify(plan));
export async function loadPlans(store: KeyValueStore, ids: string[]): Promise<Record<string, PrescriptionPlan | undefined>> {
  const entries = await Promise.all(ids.map(async (id) => [id, (await loadPlan(store, id)) ?? undefined] as const));
  return Object.fromEntries(entries);
}
