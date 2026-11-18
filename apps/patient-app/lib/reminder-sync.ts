import type { KeyValueStore } from "./kv";
import type { PatientApi, Profile } from "./patient-api";
import { loadPlans, loadSettings } from "./reminder-store";
import { loadStopped } from "./rx-status";
import { planNotices, type Notice, type PlanInput, type ReminderSettings, type VisitInput } from "./reminders";

/** Cổng tới hệ điều hành: xin quyền và thay toàn bộ lịch thông báo (tách ra để kiểm thử không cần thiết bị). */
export type Scheduler = {
  supported: boolean;
  hasPermission(): Promise<boolean>;
  /** Thay toàn bộ lịch. Các lần "nhắc lại" đang chờ được giữ nguyên, trừ khi `dropSnoozed` (tắt thông báo hoặc mất quyền). */
  replace(notices: Notice[], options?: { dropSnoozed?: boolean }): Promise<void>;
  /** Cập nhật nút trên thông báo theo cài đặt hiện tại (vd nhãn "Nhắc lại sau N phút"). */
  prepare?(settings: ReminderSettings): Promise<void>;
};

const ownerName = (profile: Profile) => (profile.relation === "SELF" ? null : profile.fullName);

/** Lấy các toa và lần khám gần đây của mọi hồ sơ (20 mục mỗi loại, mới nhất trước). */
export async function collect(patient: PatientApi, profiles: Profile[]): Promise<{ prescriptions: PlanInput[]; visits: VisitInput[] }> {
  const prescriptions: PlanInput[] = [];
  const visits: VisitInput[] = [];
  for (const profile of profiles) {
    const [rx, visit] = await Promise.all([patient.timeline(profile.id, { type: "PRESCRIPTION", limit: 20 }), patient.timeline(profile.id, { type: "VISIT", limit: 20 })]);
    for (const item of rx.items) if (item.type === "PRESCRIPTION") prescriptions.push({ id: item.id, profileId: profile.id, profileName: ownerName(profile), payload: item.payload });
    for (const item of visit.items) if (item.type === "VISIT") visits.push({ id: item.id, profileId: profile.id, profileName: ownerName(profile), payload: item.payload });
  }
  return { prescriptions, visits };
}

/**
 * Tính lại lịch nhắc từ toa hiện có rồi thay toàn bộ thông báo đã lên lịch. Chạy khi mở app, khi bệnh nhân đổi cài đặt hoặc bật/tắt nhắc.
 * Lỗi mạng thì giữ nguyên lịch cũ (không xóa), để mất mạng không làm mất nhắc.
 */
export async function syncReminders(args: { patient: PatientApi; profiles: Profile[]; store: KeyValueStore; scheduler: Scheduler; now?: Date }): Promise<{ scheduled: number; permission: boolean; next: Notice | null }> {
  const { scheduler } = args;
  if (!scheduler.supported) return { scheduled: 0, permission: false, next: null };
  const settings = await loadSettings(args.store);
  await scheduler.prepare?.(settings);
  // Tắt thông báo ngoài màn hình thì xóa hết lịch đã đặt và không lên lịch gì.
  if (!settings.notifications) { await scheduler.replace([], { dropSnoozed: true }); return { scheduled: 0, permission: await scheduler.hasPermission(), next: null }; }
  const permission = await scheduler.hasPermission();
  if (!permission) { await scheduler.replace([], { dropSnoozed: true }); return { scheduled: 0, permission: false, next: null }; }
  const { prescriptions, visits } = await collect(args.patient, args.profiles);
  const plans = await loadPlans(args.store, prescriptions.map((item) => item.id));
  const stopped = await loadStopped(args.store, prescriptions.map((item) => item.id));
  const notices = planNotices({ now: args.now ?? new Date(), prescriptions, plans, stopped, visits, settings });
  await scheduler.replace(notices);
  return { scheduled: notices.length, permission: true, next: notices[0] ?? null };
}
