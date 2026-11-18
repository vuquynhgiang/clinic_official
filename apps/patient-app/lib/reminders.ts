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
export type MedicationSettings = { enabled: boolean; times: SlotTimes };
/** Nhắc tái khám: bật/tắt, nhắc trước ngày hẹn bao nhiêu ngày (0 là đúng ngày hẹn) và vào giờ nào. */
export type RevisitSettings = { enabled: boolean; daysBefore: number; time: string };
/** `notifications` là công tắc chung cho thông báo hiện ra ngoài màn hình (thông báo của hệ điều hành). */
export type ReminderSettings = { notifications: boolean; medication: MedicationSettings; revisit: RevisitSettings };
export const REVISIT_OFFSETS: Array<{ days: number; label: string }> = [{ days: 0, label: "Cùng ngày hẹn" }, { days: 1, label: "Trước 1 ngày" }, { days: 2, label: "Trước 2 ngày" }, { days: 3, label: "Trước 3 ngày" }, { days: 7, label: "Trước 1 tuần" }];
/** Số ngày nhắc trước tối đa khi tự nhập. */
export const MAX_REVISIT_DAYS = 90;
export const DEFAULT_REVISIT: RevisitSettings = { enabled: true, daysBefore: 1, time: "08:00" };
export const DEFAULT_SETTINGS: ReminderSettings = { notifications: true, medication: { enabled: true, times: DEFAULT_TIMES }, revisit: DEFAULT_REVISIT };
/** Mỗi toa bệnh nhân bật nhắc riêng; `startDate` là ngày bắt đầu đợt dùng thuốc (YYYY-MM-DD). */
export type PrescriptionPlan = { enabled: boolean; startDate: string };

/** iOS chỉ giữ tối đa 64 thông báo đã lên lịch; để dư chỗ nên chỉ lên lịch các lần gần nhất. */
export const MAX_SCHEDULED = 60;
const MEAL_OFFSET_MIN: Record<string, number> = { BEFORE: -30, FASTING: -30, AFTER: 30 };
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
export type Notice = { id: string; at: Date; title: string; body: string };

function unitText(unit: string) { return unit.toLowerCase(); }
const doseText = (dose: number) => String(Math.round(dose * 100) / 100).replace(".", ",");

/** Các lần nhắc của một toa kể từ `now` (đã gộp thuốc cùng buổi, cùng giờ). */
export function prescriptionNotices(input: PlanInput, plan: PrescriptionPlan, settings: ReminderSettings, now: Date): Notice[] {
  if (!plan.enabled || !settings.medication.enabled) return [];
  const groups = new Map<number, { slot: DoseSlotKey; parts: Array<{ name: string; dose: number; unit: string; meal: string | null }> }>();
  for (const line of input.payload.lines) {
    const slots = doseTimes(line);
    const meal = line.mealRelation && MEAL_TEXT[line.mealRelation] ? String(line.mealRelation) : null;
    for (let day = 0; day < (line.days ?? 0); day += 1) {
      for (const slot of slots) {
        const when = at(plan.startDate, day, settings.medication.times[slot.slot], meal ? MEAL_OFFSET_MIN[meal] ?? 0 : 0);
        if (when.getTime() <= now.getTime()) continue;
        const key = when.getTime();
        const group = groups.get(key) ?? { slot: slot.slot, parts: [] };
        group.parts.push({ name: line.medicineName, dose: slot.dose, unit: line.unit, meal });
        groups.set(key, group);
      }
    }
  }
  const owner = input.profileName ? ` của ${input.profileName}` : "";
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([time, group]) => {
    const label = SLOTS.find((item) => item.key === group.slot)?.label ?? "";
    const body = group.parts.map((part) => `${part.name}: ${doseText(part.dose)} ${unitText(part.unit)}${part.meal ? ` (${MEAL_TEXT[part.meal]})` : ""}`).join("; ");
    return { id: `rx:${input.id}:${time}`, at: new Date(time), title: `Đến giờ uống thuốc buổi ${label}${owner}`, body };
  });
}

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
  return { id: `revisit:${input.id}`, at: when, title: revisit.daysBefore === 0 ? `Hôm nay có lịch tái khám${owner}` : `Sắp đến lịch tái khám${owner}`, body: `Hẹn tái khám ngày ${formatDate(date)}${place}.` };
}

/** Gộp mọi lần nhắc, sắp theo thời gian và chỉ giữ các lần gần nhất theo giới hạn của hệ điều hành. */
export function planNotices(args: { now: Date; prescriptions: PlanInput[]; plans: Record<string, PrescriptionPlan | undefined>; visits: VisitInput[]; settings: ReminderSettings }): Notice[] {
  const all: Notice[] = [];
  for (const item of args.prescriptions) { const plan = args.plans[item.id]; if (plan) all.push(...prescriptionNotices(item, plan, args.settings, args.now)); }
  if (args.settings.revisit.enabled) for (const visit of args.visits) { const notice = revisitNotice(visit, args.now, args.settings.revisit); if (notice) all.push(notice); }
  return all.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id)).slice(0, MAX_SCHEDULED);
}
