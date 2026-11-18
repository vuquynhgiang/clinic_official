import { formatDate } from "./format";
import type { DoseSlotKey, PrescriptionPayload, RxLine, VisitPayload } from "./patient-api";

/**
 * Lập lịch nhắc uống thuốc và nhắc tái khám từ toa đã đồng bộ. Phần này thuần (không đụng thiết bị) để kiểm thử được.
 * Quy tắc an toàn: chỉ nhắc từ toa đã chốt có liều cấu trúc; liều trong nội dung nhắc lấy nguyên từ toa, không tính lại.
 * Giờ là giờ địa phương của máy (bệnh nhân ở Việt Nam), không đổi múi giờ.
 */

export const SLOTS: Array<{ key: DoseSlotKey; label: string }> = [
  { key: "morning", label: "sáng" }, { key: "noon", label: "trưa" }, { key: "afternoon", label: "chiều" }, { key: "evening", label: "tối" },
];
export type SlotTimes = Record<DoseSlotKey, string>;
export const DEFAULT_TIMES: SlotTimes = { morning: "07:00", noon: "12:00", afternoon: "17:00", evening: "20:00" };
/** Nhắc uống thuốc: bật/tắt chung và giờ từng buổi. Thông báo luôn ghi tên thuốc và liều. */
export type MedicationSettings = { enabled: boolean; times: SlotTimes; snoozeMinutes: number };
/** Nút "Nhắc lại" trên thông báo uống thuốc hẹn lại sau bao nhiêu phút (bệnh nhân chọn trong Hẹn giờ). */
export const SNOOZE_OPTIONS = [5, 10, 15, 30, 60] as const;
export const DEFAULT_SNOOZE_MINUTES = 10;
/** Nhắc tái khám: bật/tắt, nhắc trước ngày hẹn bao nhiêu ngày (0 là đúng ngày hẹn) và vào giờ nào. */
export type RevisitSettings = { enabled: boolean; daysBefore: number; time: string };
/** `notifications` là công tắc chung cho thông báo hiện ra ngoài màn hình (thông báo của hệ điều hành). */
export type ReminderSettings = { notifications: boolean; medication: MedicationSettings; revisit: RevisitSettings };
export const REVISIT_OFFSETS: Array<{ days: number; label: string }> = [{ days: 0, label: "Cùng ngày hẹn" }, { days: 1, label: "Trước 1 ngày" }, { days: 2, label: "Trước 2 ngày" }, { days: 3, label: "Trước 3 ngày" }, { days: 7, label: "Trước 1 tuần" }];
/** Số ngày nhắc trước tối đa khi tự nhập. */
export const MAX_REVISIT_DAYS = 90;
export const DEFAULT_REVISIT: RevisitSettings = { enabled: true, daysBefore: 1, time: "08:00" };
export const DEFAULT_SETTINGS: ReminderSettings = { notifications: true, medication: { enabled: true, times: DEFAULT_TIMES, snoozeMinutes: DEFAULT_SNOOZE_MINUTES }, revisit: DEFAULT_REVISIT };
/** Mỗi toa bệnh nhân bật nhắc riêng; `startDate` là ngày bắt đầu đợt dùng thuốc (YYYY-MM-DD). */
export type PrescriptionPlan = { enabled: boolean; startDate: string };

/** Kế hoạch nhắc hiệu lực của một toa: toa đã dừng dùng thì không nhắc; bệnh nhân đã chọn bật/tắt thì theo lựa chọn đó; chưa chọn gì thì mặc định bật và bắt đầu từ ngày kê toa. */
export function resolvePlan(input: Pick<PlanInput, "payload">, saved: PrescriptionPlan | null | undefined, stopped: boolean, now: Date): PrescriptionPlan {
  const startDate = saved?.startDate ?? (input.payload.visitDate || todayLocal(now));
  if (stopped) return { enabled: false, startDate };
  return saved ?? { enabled: true, startDate };
}

/** iOS chỉ giữ tối đa 64 thông báo đã lên lịch; để dư chỗ nên chỉ lên lịch các lần gần nhất. */
export const MAX_SCHEDULED = 60;
const MEAL_TEXT: Record<string, string> = { BEFORE: "trước ăn", AFTER: "sau ăn", WITH: "trong bữa ăn", FASTING: "lúc đói", BEDTIME: "trước khi ngủ" };
/** Toa kê "N lần/ngày" không nói buổi nào: chỉ gán giờ theo thông lệ, liều vẫn lấy từ toa. Bệnh nhân đổi được giờ từng buổi trong Cài đặt. */
const SLOTS_BY_TIMES_PER_DAY: Record<number, DoseSlotKey[]> = {
  1: ["morning"], 2: ["morning", "evening"], 3: ["morning", "afternoon", "evening"], 4: ["morning", "noon", "afternoon", "evening"],
};

export type DoseTime = { slot: DoseSlotKey; dose: number };
/** Các buổi uống của một dòng toa; rỗng nếu thuốc dùng khi cần, thiếu liều hoặc thiếu số ngày (không suy diễn). */
export function doseTimes(line: RxLine): DoseTime[] {
  if (line.asNeeded || !line.days || line.days <= 0) return [];
  if (line.doseSchedule && line.doseSchedule.length > 0) return line.doseSchedule.filter((item) => item.dose > 0);
  const slots = line.timesPerDay ? SLOTS_BY_TIMES_PER_DAY[line.timesPerDay] : undefined;
  if (slots && line.dosePerTime && line.dosePerTime > 0) return slots.map((slot) => ({ slot, dose: line.dosePerTime as number }));
  return [];
}

export const isValidTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
/** Ngày lịch "YYYY-MM-DD" cộng `days` ngày, ghép với "HH:mm", theo giờ địa phương. */
function at(date: string, days: number, time: string, offsetMin = 0): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d + days, h, min + offsetMin);
}
export const todayLocal = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

export type PlanInput = { id: string; profileId: string; profileName: string | null; payload: PrescriptionPayload };
export type VisitInput = { id: string; profileId: string; profileName: string | null; payload: VisitPayload };
/** `kind` "dose" là nhắc uống thuốc (có nút Đã uống/Nhắc lại), "revisit" là nhắc tái khám. */
export type Notice = { id: string; at: Date; title: string; body: string; lines?: string[]; kind?: "dose" | "revisit" };

function unitText(unit: string) { return unit.toLowerCase(); }
const doseText = (dose: number) => String(Math.round(dose * 100) / 100).replace(".", ",");

/** Nhãn toa ghi phía trước từng dòng thuốc: mã phiếu khám, không có thì ngày kê toa. */
const rxLabel = (input: PlanInput) => input.payload.visitCode || `Toa ${formatDate(input.payload.visitDate)}`;

type DoseEntry = { input: PlanInput; plan: PrescriptionPlan };

/** Gộp mọi liều thuốc có `accept(giờ)` thành từng nhóm theo hồ sơ, ngày và buổi; mỗi dòng ghi mã toa. Giờ là giờ buổi trong Cài đặt; dặn trước/sau ăn chỉ ghi chú cạnh thuốc, không dời giờ. */
function doseGroups(entries: DoseEntry[], settings: ReminderSettings, accept: (when: Date) => boolean): Notice[] {
  const groups = new Map<string, { profileName: string | null; slot: DoseSlotKey; date: Date; lines: string[] }>();
  for (const { input, plan } of entries) {
    if (!plan.enabled) continue;
    for (const line of input.payload.lines) {
      const slots = doseTimes(line);
      const meal = line.mealRelation && MEAL_TEXT[line.mealRelation] ? String(line.mealRelation) : null;
      for (let day = 0; day < (line.days ?? 0); day += 1) {
        for (const slot of slots) {
          const when = at(plan.startDate, day, settings.medication.times[slot.slot]);
          if (!accept(when)) continue;
          const key = `${input.profileId}|${todayLocal(when)}|${slot.slot}`;
          const group = groups.get(key) ?? { profileName: input.profileName, slot: slot.slot, date: when, lines: [] };
          group.lines.push(`${rxLabel(input)} · ${line.medicineName}: ${doseText(slot.dose)} ${unitText(line.unit)}${meal ? ` (${MEAL_TEXT[meal]})` : ""}`);
          groups.set(key, group);
        }
      }
    }
  }
  return [...groups.entries()].sort((a, b) => a[1].date.getTime() - b[1].date.getTime() || a[0].localeCompare(b[0])).map(([key, group]) => {
    const label = SLOTS.find((item) => item.key === group.slot)?.label ?? "";
    const owner = group.profileName ? ` của ${group.profileName}` : "";
    return { id: `dose:${key}`, at: group.date, title: `Đến giờ uống thuốc buổi ${label}${owner}`, body: group.lines.join("\n"), lines: group.lines, kind: "dose" as const };
  });
}

/** Các lần nhắc uống thuốc kể từ `now`: mọi thuốc của mọi toa đang nhắc cùng buổi (cùng hồ sơ) vào một thông báo. */
export function medicationNotices(entries: DoseEntry[], settings: ReminderSettings, now: Date): Notice[] {
  if (!settings.medication.enabled) return [];
  return doseGroups(entries, settings, (when) => when.getTime() > now.getTime());
}

/** Mọi liều của một ngày lịch (YYYY-MM-DD) kể cả buổi đã qua, để hiện danh sách tick "đã uống"; không phụ thuộc công tắc nhắc. Id trùng với id của thông báo cùng buổi. */
export function dosesOnDay(entries: DoseEntry[], settings: ReminderSettings, day: string): Notice[] {
  return doseGroups(entries, settings, (when) => todayLocal(when) === day);
}

/** Kế hoạch theo dõi liều: chỉ loại toa đã dừng dùng; công tắc nhắc của toa không ảnh hưởng việc ghi nhận đã uống. */
export function trackingPlan(input: Pick<PlanInput, "payload">, saved: PrescriptionPlan | null | undefined, stopped: boolean, now: Date): PrescriptionPlan {
  return { startDate: resolvePlan(input, saved, stopped, now).startDate, enabled: !stopped };
}

/** Các lần nhắc của riêng một toa (dùng để đếm số lần nhắc còn lại ở màn toa). */
export const prescriptionNotices = (input: PlanInput, plan: PrescriptionPlan, settings: ReminderSettings, now: Date): Notice[] => medicationNotices([{ input, plan }], settings, now);

/**
 * Nhắc tái khám theo cài đặt: nhắc trước ngày hẹn `daysBefore` ngày vào giờ `time` (0 ngày là đúng ngày hẹn).
 * Đã quá giờ nhắc đó rồi thì không nhắc nữa (không tự dời sang ngày khác); ngày hẹn đã qua hoặc không có thì không nhắc.
 */
export function revisitNotice(input: VisitInput, now: Date, revisit: RevisitSettings = DEFAULT_REVISIT): Notice | null {
  const date = input.payload.revisitDate;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidTime(revisit.time)) return null;
  const when = at(date, -Math.max(0, revisit.daysBefore), revisit.time);
  if (when.getTime() <= now.getTime()) return null;
  const owner = input.profileName ? ` của ${input.profileName}` : "";
  const place = input.payload.clinicName ? ` tại ${input.payload.clinicName}` : "";
  return { id: `revisit:${input.id}`, at: when, title: revisit.daysBefore === 0 ? `Hôm nay có lịch tái khám${owner}` : `Sắp đến lịch tái khám${owner}`, body: `Hẹn tái khám ngày ${formatDate(date)}${place}.`, kind: "revisit" };
}

/** Gộp mọi lần nhắc, sắp theo thời gian và chỉ giữ các lần gần nhất theo giới hạn của hệ điều hành. */
export function planNotices(args: { now: Date; prescriptions: PlanInput[]; plans: Record<string, PrescriptionPlan | undefined>; stopped?: ReadonlySet<string>; visits: VisitInput[]; settings: ReminderSettings }): Notice[] {
  const all: Notice[] = [];
  all.push(...medicationNotices(args.prescriptions.map((item) => ({ input: item, plan: resolvePlan(item, args.plans[item.id], args.stopped?.has(item.id) === true, args.now) })), args.settings, args.now));
  if (args.settings.revisit.enabled) for (const visit of args.visits) { const notice = revisitNotice(visit, args.now, args.settings.revisit); if (notice) all.push(notice); }
  return all.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id)).slice(0, MAX_SCHEDULED);
}
