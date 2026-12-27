import { clinicDateFor, groupForRevisit, RevisitReminderDomainError, type RevisitReminderGroup } from "../domain/revisit-reminder-command";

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
  /** true nếu bệnh nhân đã có một Visit (chưa hủy) với visitDate từ revisitDate này trở đi (đã quay lại tái khám). */
  hasLaterVisit: boolean;
  /** true nếu bệnh nhân đã có lịch hẹn Đã đặt từ hôm nay trở đi: đã hẹn lại, không cần nhắc (D64). */
  hasUpcomingAppointment: boolean;
};

export type UpcomingRevisit = Omit<RevisitCandidate, "hasLaterVisit" | "hasUpcomingAppointment">;
export type UpcomingRevisitResult = { clinicDate: string; from: string; to: string; items: UpcomingRevisit[] };

export const DEFAULT_UPCOMING_DAYS = 30;
export const MAX_UPCOMING_DAYS = 90;

export interface RevisitReminderRepository {
  /** Mọi Visit DRAFT có revisitDate không null, trong khoảng [90 ngày trước hôm nay, hôm nay] — đủ để phủ cả OVERDUE lẫn DUE_TODAY mà không quét toàn bảng. */
  listCandidates(clinicDate: string): Promise<RevisitCandidate[]>;
  /**
   * Lịch tái khám có ngày hẹn trong [from, to] (YYYY-MM-DD): phiếu chưa hủy, bệnh nhân chưa quay lại sau ngày hẹn, và chưa có lịch hẹn
   * (đã đặt hoặc đã đến) nào trong đúng ngày đó, vì khi đã đặt lịch thì lịch hẹn thay cho ngày tái khám trên phiếu.
   */
  listUpcoming(from: string, to: string): Promise<UpcomingRevisit[]>;
}

export async function listRevisitReminders(repository: RevisitReminderRepository, now = new Date()): Promise<RevisitReminderResult> {
  const clinicDate = clinicDateFor(now);
  const candidates = await repository.listCandidates(clinicDate);
  const dueToday: RevisitReminder[] = [];
  const overdue: RevisitReminder[] = [];
  for (const candidate of candidates) {
    if (candidate.hasLaterVisit || candidate.hasUpcomingAppointment) continue;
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

/** Lịch tái khám sắp tới (từ hôm nay theo giờ phòng khám, backend xác định) trong `days` ngày, sắp theo ngày hẹn. */
export async function listUpcomingRevisits(repository: RevisitReminderRepository, input: { days?: unknown }, now = new Date()): Promise<UpcomingRevisitResult> {
  const raw = input.days === undefined || input.days === "" ? DEFAULT_UPCOMING_DAYS : Number(input.days);
  if (!Number.isInteger(raw) || raw < 1 || raw > MAX_UPCOMING_DAYS) throw new RevisitReminderDomainError("VALIDATION_ERROR", `Số ngày phải từ 1 đến ${MAX_UPCOMING_DAYS}.`);
  const from = clinicDateFor(now);
  const end = new Date(`${from}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + raw);
  const to = end.toISOString().slice(0, 10);
  const items = await repository.listUpcoming(from, to);
  items.sort((left, right) => left.revisitDate.localeCompare(right.revisitDate) || left.patientName.localeCompare(right.patientName, "vi"));
  return { clinicDate: from, from, to, items };
}
