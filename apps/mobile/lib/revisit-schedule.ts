import { lastNDaysUtc } from "./dates";
import { getRevisitReminders, type RevisitReminder } from "./reminders-api";
import { listRecentVisits } from "./visits-api";

export type ScheduleItem = Omit<RevisitReminder, "group"> & { group: "OVERDUE" | "UPCOMING"; daysUntil: number };
export type RevisitSchedule = { clinicDate: string; overdue: ScheduleItem[]; upcoming: ScheduleItem[] };

/** Lịch hẹn trong vòng bấy nhiêu ngày tới được tính là cần nhắc (chuông, thông báo). */
export const NOTIFY_WITHIN_DAYS = 2;
const LOOKBACK_DAYS = 120;
const CACHE_MS = 30_000;

function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function daysUntilLabel(days: number): string {
  return days <= 0 ? "Hôm nay" : days === 1 ? "Ngày mai" : `Còn ${days} ngày`;
}

let cache: { at: number; value: Promise<RevisitSchedule> } | null = null;

/**
 * API nhắc hẹn của backend chỉ trả lịch quá hạn và lịch đúng 2 ngày nữa, nên lịch hẹn ngày mai/xa hơn
 * không có trong đó. Quá hạn lấy từ API (backend định nghĩa), lịch sắp tới dựng từ các phiếu khám gần đây
 * (mỗi bệnh nhân lấy lịch hẹn gần nhất từ hôm nay trở đi). Kết quả dùng chung giữa chuông, thông báo và tab Lịch hẹn.
 */
export function loadRevisitSchedule(force = false): Promise<RevisitSchedule> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const value = (async (): Promise<RevisitSchedule> => {
    const reminders = await getRevisitReminders();
    const today = reminders.clinicDate;
    const visits = await listRecentVisits(lastNDaysUtc(today, LOOKBACK_DAYS)[0].iso, 20);
    const seen = new Set<string>();
    const upcoming: ScheduleItem[] = visits
      .filter((visit) => visit.status !== "CANCELLED" && visit.revisitDate && visit.revisitDate.slice(0, 10) >= today)
      .sort((a, b) => (a.revisitDate ?? "").localeCompare(b.revisitDate ?? ""))
      .filter((visit) => (seen.has(visit.patientId) ? false : (seen.add(visit.patientId), true)))
      .map((visit) => {
        const revisitDate = (visit.revisitDate as string).slice(0, 10);
        return {
          visitId: visit.id, patientId: visit.patientId, patientCode: visit.patient.patientCode, patientName: visit.patient.fullName,
          phoneRaw: visit.patient.phoneRaw, visitDate: visit.visitDate, revisitDate, group: "UPCOMING" as const,
          overdueDays: 0, daysUntil: diffDays(today, revisitDate),
        };
      });
    const overdue: ScheduleItem[] = reminders.overdue.map((item) => ({ ...item, group: "OVERDUE" as const, daysUntil: -item.overdueDays }));
    return { clinicDate: today, overdue, upcoming };
  })();
  cache = { at: Date.now(), value };
  value.catch(() => { if (cache?.value === value) cache = null; });
  return value;
}

export function notifiable(schedule: RevisitSchedule): { overdue: ScheduleItem[]; upcoming: ScheduleItem[] } {
  return { overdue: schedule.overdue, upcoming: schedule.upcoming.filter((item) => item.daysUntil <= NOTIFY_WITHIN_DAYS) };
}
