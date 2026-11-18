import { formatDate } from "./format";
import type { VisitPayload } from "./patient-api";
import type { Notice } from "./reminders";
import { todayLocal } from "./reminders";

/** Các lần nhắc còn lại trong ngày `now` (giờ máy), theo thứ tự thời gian. */
export function remainingToday(notices: Notice[], now: Date): Notice[] {
  const today = todayLocal(now);
  return notices.filter((notice) => notice.at.getTime() > now.getTime() && todayLocal(notice.at) === today).sort((a, b) => a.at.getTime() - b.at.getTime());
}

const MS_PER_DAY = 86_400_000;
export type UpcomingRevisit = { id: string; date: string; clinicName: string | null; daysLeft: number; label: string };
/** Các ngày hẹn tái khám từ hôm nay trở đi (ngày lịch YYYY-MM-DD), sớm nhất trước, kèm số ngày còn lại; mỗi ngày hẹn chỉ lấy một lần. */
export function upcomingRevisits(visits: Array<{ id: string; payload: VisitPayload }>, now: Date): UpcomingRevisit[] {
  const today = todayLocal(now);
  const [ty, tm, td] = today.split("-").map(Number);
  const seen = new Set<string>();
  return visits
    .filter((visit) => !!visit.payload.revisitDate && /^\d{4}-\d{2}-\d{2}$/.test(visit.payload.revisitDate) && visit.payload.revisitDate >= today)
    .sort((a, b) => (a.payload.revisitDate as string).localeCompare(b.payload.revisitDate as string))
    .filter((visit) => { const key = `${visit.payload.revisitDate}|${visit.payload.clinicName ?? ""}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .map((visit) => {
      const date = visit.payload.revisitDate as string;
      const [y, m, d] = date.split("-").map(Number);
      const daysLeft = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / MS_PER_DAY);
      return { id: visit.id, date, clinicName: visit.payload.clinicName, daysLeft, label: daysLeft === 0 ? "Hôm nay" : daysLeft === 1 ? "Ngày mai" : `Còn ${daysLeft} ngày (${formatDate(date)})` };
    });
}

/** Ngày hẹn tái khám gần nhất từ hôm nay trở đi, hoặc null. */
export function nextRevisit(visits: Array<{ id?: string; payload: VisitPayload }>, now: Date): { date: string; clinicName: string | null; daysLeft: number; label: string } | null {
  return upcomingRevisits(visits.map((visit, index) => ({ id: visit.id ?? String(index), payload: visit.payload })), now)[0] ?? null;
}

const MONTH_LABELS = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12"];
/** Số lần khám theo từng tháng trong `months` tháng gần nhất (tháng hiện tại ở cuối), cho biểu đồ cột. */
export function visitsByMonth(visits: Array<{ payload: VisitPayload; occurredAt: string }>, now: Date, months = 6): Array<{ label: string; count: number }> {
  const result: Array<{ label: string; count: number; key: string }> = [];
  for (let back = months - 1; back >= 0; back -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    result.push({ label: MONTH_LABELS[d.getMonth()], count: 0, key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` });
  }
  for (const visit of visits) {
    const key = (visit.payload.visitDate || visit.occurredAt).slice(0, 7);
    const slot = result.find((item) => item.key === key);
    if (slot) slot.count += 1;
  }
  return result.map(({ label, count }) => ({ label, count }));
}

export type ProfileStep = { key: "name" | "birth" | "gender"; label: string; done: boolean };
/** Các thông tin cần có để phòng khám nhận ra hồ sơ: họ tên, ngày sinh, giới tính (dị ứng và bệnh nền là tùy chọn). */
export function profileSteps(profile: { fullName: string; birthDate: string | null; gender: string | null }): { steps: ProfileStep[]; done: number; complete: boolean } {
  const steps: ProfileStep[] = [
    { key: "name", label: "Họ tên", done: profile.fullName.trim() !== "" },
    { key: "birth", label: "Ngày sinh", done: !!profile.birthDate },
    { key: "gender", label: "Giới tính", done: !!profile.gender },
  ];
  const done = steps.filter((step) => step.done).length;
  return { steps, done, complete: done === steps.length };
}
