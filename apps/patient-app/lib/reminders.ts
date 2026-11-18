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
/** Thứ tự và nhãn các thời điểm uống so với bữa ăn trong một buổi; thuốc không ghi thời điểm xếp cuối. */
const TIMING_ORDER: Array<{ key: string | null; label: string }> = [{ key: "FASTING", label: "Lúc đói" }, { key: "BEFORE", label: "Trước ăn" }, { key: "WITH", label: "Trong bữa ăn" }, { key: "AFTER", label: "Sau ăn" }, { key: "BEDTIME", label: "Trước khi ngủ" }, { key: null, label: "Không dặn" }];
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
export type Notice = { id: string; at: Date; title: string; body: string; kind?: "dose" | "revisit"; slot?: DoseSlotKey; groups?: TimingGroup[]; rxIds?: string[] };
/** Thuốc của một buổi xếp theo thời điểm uống so với bữa ăn; trong mỗi nhóm, thuốc cùng toa nằm chung một dòng (`meds`). */
export type TimingGroup = { timing: string | null; label: string; items: Array<{ rxId: string; rxLabel: string; meds: string[] }> };

function unitText(unit: string) { return unit.toLowerCase(); }
const doseText = (dose: number) => String(Math.round(dose * 100) / 100).replace(".", ",");

/** Nhãn toa ghi phía trước từng dòng thuốc: mã phiếu khám, không có thì ngày kê toa. */
const rxLabel = (input: PlanInput) => input.payload.visitCode || `Toa ${formatDate(input.payload.visitDate)}`;

type DoseEntry = { input: PlanInput; plan: PrescriptionPlan };

/** Id của một buổi uống (theo hồ sơ, ngày và buổi, không theo toa): dùng chung cho thông báo, ô tick và lịch sử đã uống. */
export const doseId = (profileId: string, date: string, slot: DoseSlotKey) => `dose:${profileId}|${date}|${slot}`;

/** Gộp mọi liều thuốc có `accept(giờ)` thành từng nhóm theo hồ sơ, ngày và buổi. Trong mỗi buổi, thuốc xếp theo thời điểm uống (trước, trong, sau ăn...) và theo toa: mỗi toa một dòng, các thuốc cùng toa ngăn bằng dấu phẩy. Giờ là giờ buổi trong Cài đặt; dặn trước/sau ăn không dời giờ. */
function doseGroups(entries: DoseEntry[], settings: ReminderSettings, accept: (when: Date) => boolean): Notice[] {
  type Part = { rxId: string; rxLabel: string; meal: string | null; text: string };
  const groups = new Map<string, { profileName: string | null; slot: DoseSlotKey; date: Date; parts: Part[] }>();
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
          const group = groups.get(key) ?? { profileName: input.profileName, slot: slot.slot, date: when, parts: [] };
          group.parts.push({ rxId: input.id, rxLabel: rxLabel(input), meal, text: `${line.medicineName}: ${doseText(slot.dose)} ${unitText(line.unit)}` });
          groups.set(key, group);
        }
      }
    }
  }
  return [...groups.entries()].sort((a, b) => a[1].date.getTime() - b[1].date.getTime() || a[0].localeCompare(b[0])).map(([key, group]) => {
    const label = SLOTS.find((item) => item.key === group.slot)?.label ?? "";
    const owner = group.profileName ? ` của ${group.profileName}` : "";
    const timingGroups: TimingGroup[] = TIMING_ORDER.map(({ key: timing, label: timingLabel }) => {
      const items: TimingGroup["items"] = [];
      for (const part of group.parts.filter((item) => item.meal === timing)) {
        const existing = items.find((item) => item.rxId === part.rxId);
        if (existing) existing.meds.push(part.text); else items.push({ rxId: part.rxId, rxLabel: part.rxLabel, meds: [part.text] });
      }
      return { timing, label: timingLabel, items };
    }).filter((item) => item.items.length > 0);
    const body = timingGroups.flatMap((item) => [item.label, ...item.items.map((entry) => `• ${entry.rxLabel}: ${entry.meds.join(", ")}`)]).join("\n");
    return { id: `dose:${key}`, at: group.date, title: `Đến giờ uống thuốc buổi ${label}${owner}`, body, groups: timingGroups, rxIds: [...new Set(group.parts.map((part) => part.rxId))], slot: group.slot, kind: "dose" as const };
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

/** Tiến độ uống của riêng một toa trong ngày `day`: số buổi đã uống trên tổng số buổi toa này có hôm đó. */
export function doseProgress(entry: DoseEntry, settings: ReminderSettings, taken: ReadonlySet<string>, day: string): { done: number; total: number } {
  const doses = dosesOnDay([entry], settings, day);
  return { done: doses.filter((dose) => taken.has(dose.id)).length, total: doses.length };
}

/** Kế hoạch theo dõi liều: chỉ loại toa đã dừng dùng; công tắc nhắc của toa không ảnh hưởng việc ghi nhận đã uống. */
export function trackingPlan(input: Pick<PlanInput, "payload">, saved: PrescriptionPlan | null | undefined, stopped: boolean, now: Date): PrescriptionPlan {
  return { startDate: resolvePlan(input, saved, stopped, now).startDate, enabled: !stopped };
}

/** Toàn bộ đợt dùng thuốc của một toa: mỗi ngày kèm các buổi phải uống (không lặp buổi), sắp theo ngày; dùng cho lưới theo dõi trong chi tiết toa. */
export function courseSchedule(input: Pick<PlanInput, "payload">, startDate: string): Array<{ date: string; slots: DoseSlotKey[] }> {
  const byDate = new Map<string, Set<DoseSlotKey>>();
  for (const line of input.payload.lines) {
    const slots = doseTimes(line);
    for (let day = 0; day < (line.days ?? 0); day += 1) {
      const date = todayLocal(at(startDate, day, "00:00"));
      const set = byDate.get(date) ?? new Set<DoseSlotKey>();
      for (const slot of slots) set.add(slot.slot);
      byDate.set(date, set);
    }
  }
  const order = SLOTS.map((item) => item.key);
  return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, set]) => ({ date, slots: order.filter((key) => set.has(key)) }));
}

/** Thuốc của toa có lịch uống vào buổi `slot`, xếp theo thời điểm uống so với bữa ăn (trước, trong, sau ăn...); `dose` là liều của riêng buổi này. Dùng cho tab Sáng/Trưa/Chiều/Tối trong chi tiết toa. */
export function slotMedicines(payload: Pick<PrescriptionPayload, "lines">, slot: DoseSlotKey): Array<{ timing: string | null; label: string; entries: Array<{ line: RxLine; dose: number }> }> {
  const entries = payload.lines.flatMap((line) => doseTimes(line).filter((time) => time.slot === slot).map((time) => ({ line, dose: time.dose, meal: line.mealRelation && MEAL_TEXT[line.mealRelation] ? String(line.mealRelation) : null })));
  return TIMING_ORDER.map(({ key, label }) => ({ timing: key, label, entries: entries.filter((entry) => entry.meal === key).map(({ line, dose }) => ({ line, dose })) })).filter((group) => group.entries.length > 0);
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
