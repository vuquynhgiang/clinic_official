import { clinicDateFor, groupForRevisit, type RevisitReminderGroup } from "../domain/revisit-reminder-command";

export type RevisitReminder = {
  visitId: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  phoneRaw: string | null;
  visitDate: string;
  revisitDate: string;
  group: RevisitReminderGroup;
  overdueDays: number;
};

export type RevisitReminderResult = {
  clinicDate: string;
  dueToday: RevisitReminder[];
  overdue: RevisitReminder[];
  total: number;
};

export type RevisitCandidate = {
  visitId: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  phoneRaw: string | null;
  visitDate: string;
  revisitDate: string;
  /** true nếu bệnh nhân đã có một Visit khác với visitDate sau revisitDate này (đã quay lại tái khám). */
  hasLaterVisit: boolean;
};

export interface RevisitReminderRepository {
  /** Mọi Visit DRAFT có revisitDate không null, trong khoảng [90 ngày trước hôm nay, hôm nay] — đủ để phủ cả OVERDUE lẫn DUE_TODAY mà không quét toàn bảng. */
  listCandidates(clinicDate: string): Promise<RevisitCandidate[]>;
}

export async function listRevisitReminders(repository: RevisitReminderRepository, now = new Date()): Promise<RevisitReminderResult> {
  const clinicDate = clinicDateFor(now);
  const candidates = await repository.listCandidates(clinicDate);
  const dueToday: RevisitReminder[] = [];
  const overdue: RevisitReminder[] = [];
  for (const candidate of candidates) {
    if (candidate.hasLaterVisit) continue;
    const group = groupForRevisit(candidate.revisitDate, clinicDate);
    if (!group) continue;
    const overdueDays = group === "OVERDUE" ? daysBetween(candidate.revisitDate, clinicDate) : 0;
    const reminder: RevisitReminder = { visitId: candidate.visitId, patientId: candidate.patientId, patientCode: candidate.patientCode, patientName: candidate.patientName, phoneRaw: candidate.phoneRaw, visitDate: candidate.visitDate, revisitDate: candidate.revisitDate, group, overdueDays };
    if (group === "DUE_TODAY") dueToday.push(reminder); else overdue.push(reminder);
  }
  dueToday.sort((left, right) => left.patientName.localeCompare(right.patientName, "vi"));
  overdue.sort((left, right) => right.overdueDays - left.overdueDays || left.patientName.localeCompare(right.patientName, "vi"));
  return { clinicDate, dueToday, overdue, total: dueToday.length + overdue.length };
}

function daysBetween(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.round((end - start) / 86_400_000);
}
