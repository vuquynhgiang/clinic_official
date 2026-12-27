import type { PrismaClient } from "@/generated/prisma/client";
import { dateOnlyFromDate } from "../domain/revisit-reminder-command";
import { clinicDayRange, clinicToday } from "@/shared/clinic-date";
import type { RevisitCandidate, RevisitReminderRepository, UpcomingRevisit } from "../application/revisit-reminder-service";

/** Quét xa về quá khứ đủ để phủ mọi lịch "Quá hạn" chưa xử lý; quá hạn lâu hơn mức này gần như chắc chắn bệnh nhân đã không quay lại và không còn hữu ích để nhắc. */
const OVERDUE_LOOKBACK_DAYS = 365;

export class PrismaRevisitReminderRepository implements RevisitReminderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listCandidates(clinicDate: string): Promise<RevisitCandidate[]> {
    const lookbackDate = new Date(`${clinicDate}T00:00:00.000Z`);
    lookbackDate.setUTCDate(lookbackDate.getUTCDate() - OVERDUE_LOOKBACK_DAYS);

    const visitsWithRevisit = await this.prisma.visit.findMany({
      // Phiếu đã hủy không còn là lịch tái khám hợp lệ; bệnh nhân ngưng hoạt động thì không nhắc.
      where: { revisitDate: { not: null, gte: lookbackDate }, status: { not: "CANCELLED" }, patient: { active: true } },
      select: { id: true, patientId: true, visitDate: true, revisitDate: true, patient: { select: { id: true, patientCode: true, fullName: true, phoneRaw: true } } },
      orderBy: [{ visitDate: "desc" }],
    });
    if (visitsWithRevisit.length === 0) return [];

    const patientIds = [...new Set(visitsWithRevisit.map((visit) => visit.patientId))];
    const latestVisitByPatient = await this.prisma.visit.groupBy({ by: ["patientId"], where: { patientId: { in: patientIds }, status: { not: "CANCELLED" } }, _max: { visitDate: true } });
    const latestVisitDateByPatient = new Map(latestVisitByPatient.map((row) => [row.patientId, row._max.visitDate]));
    const rebooked = await this.prisma.appointment.findMany({ where: { patientId: { in: patientIds }, status: "BOOKED", scheduledAt: { gte: clinicDayRange(clinicDate).start } }, select: { patientId: true }, distinct: ["patientId"] });
    const rebookedPatients = new Set(rebooked.map((row) => row.patientId));

    // Nhiều phiếu cùng hẹn một ngày: chỉ một dòng (phiếu mới nhất, vì đã sắp visitDate giảm dần).
    const seen = new Set<string>();
    return visitsWithRevisit.filter((visit) => {
      const key = `${visit.patientId}|${dateOnlyFromDate(visit.revisitDate!)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((visit) => {
      const revisitDate = dateOnlyFromDate(visit.revisitDate!);
      const latestVisitDate = latestVisitDateByPatient.get(visit.patientId);
      // Quay lại khám từ đúng ngày hẹn trở đi là đã tái khám (phiếu gốc luôn có ngày khám trước ngày hẹn).
      const hasLaterVisit = latestVisitDate ? dateOnlyFromDate(latestVisitDate) >= revisitDate : false;
      return {
        visitId: visit.id,
        patientId: visit.patientId,
        patientCode: visit.patient.patientCode,
        patientName: visit.patient.fullName,
        phoneRaw: visit.patient.phoneRaw,
        visitDate: dateOnlyFromDate(visit.visitDate),
        revisitDate,
        hasLaterVisit,
        hasUpcomingAppointment: rebookedPatients.has(visit.patientId),
      };
    });
  }

  async listUpcoming(from: string, to: string): Promise<UpcomingRevisit[]> {
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    const toDate = new Date(`${to}T00:00:00.000Z`);
    const visits = await this.prisma.visit.findMany({
      where: { revisitDate: { gte: fromDate, lte: toDate }, status: { not: "CANCELLED" } },
      select: { id: true, patientId: true, visitDate: true, revisitDate: true, patient: { select: { id: true, patientCode: true, fullName: true, phoneRaw: true, active: true } } },
      orderBy: [{ revisitDate: "asc" }, { visitDate: "desc" }],
    });
    if (visits.length === 0) return [];
    const patientIds = [...new Set(visits.map((visit) => visit.patientId))];
    const latest = await this.prisma.visit.groupBy({ by: ["patientId"], where: { patientId: { in: patientIds }, status: { not: "CANCELLED" } }, _max: { visitDate: true } });
    const latestByPatient = new Map(latest.map((row) => [row.patientId, row._max.visitDate]));
    // Lịch hẹn thật trong khoảng (mở rộng 1 ngày hai đầu vì ngày lịch tính theo giờ phòng khám, không theo UTC) thay cho ngày tái khám trên phiếu.
    const appointments = await this.prisma.appointment.findMany({
      where: { patientId: { in: patientIds }, status: { in: ["BOOKED", "ARRIVED"] }, scheduledAt: { gte: new Date(fromDate.getTime() - 86_400_000), lt: new Date(toDate.getTime() + 2 * 86_400_000) } },
      select: { patientId: true, scheduledAt: true },
    });
    const bookedDays = new Set(appointments.map((appointment) => `${appointment.patientId}|${clinicToday(appointment.scheduledAt)}`));
    const seen = new Set<string>();
    const items: UpcomingRevisit[] = [];
    for (const visit of visits) {
      const revisitDate = dateOnlyFromDate(visit.revisitDate!);
      const latestVisitDate = latestByPatient.get(visit.patientId);
      if (!visit.patient.active || (latestVisitDate && dateOnlyFromDate(latestVisitDate) >= revisitDate)) continue;
      if (bookedDays.has(`${visit.patientId}|${revisitDate}`)) continue;
      const key = `${visit.patientId}|${revisitDate}`;
      if (seen.has(key)) continue; // một bệnh nhân có nhiều phiếu cùng hẹn một ngày: chỉ hiện một dòng
      seen.add(key);
      items.push({ visitId: visit.id, patientId: visit.patientId, patientCode: visit.patient.patientCode, patientName: visit.patient.fullName, phoneRaw: visit.patient.phoneRaw, visitDate: dateOnlyFromDate(visit.visitDate), revisitDate });
    }
    return items;
  }
}
