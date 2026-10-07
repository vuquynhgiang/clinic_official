import { mobileFetch } from "./api";

export type RevisitReminder = {
  visitId: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  phoneRaw: string | null;
  visitDate: string;
  revisitDate: string;
  group: "DUE_TODAY" | "OVERDUE";
  overdueDays: number;
};

export type RevisitRemindersResponse = { clinicDate: string; dueToday: RevisitReminder[]; overdue: RevisitReminder[]; total: number };

// Lưu ý: "dueToday" là tên gọi của backend nhưng KHÔNG có nghĩa "hôm nay" — thực chất
// là revisitDate == hôm nay + 2 ngày (xem revisit-reminder-command.ts). Hiển thị đúng
// nghĩa này ở UI, không dịch thành "hôm nay" để tránh hiểu nhầm.
export function getRevisitReminders() {
  return mobileFetch<RevisitRemindersResponse>("/api/reminders/revisits");
}
