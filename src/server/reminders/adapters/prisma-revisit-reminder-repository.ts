import type { PrismaClient } from "@/generated/prisma/client";
import { dateOnlyFromDate } from "../domain/revisit-reminder-command";
import type { RevisitCandidate, RevisitReminderRepository } from "../application/revisit-reminder-service";

/** Quét xa về quá khứ đủ để phủ mọi lịch "Quá hạn" chưa xử lý; quá hạn lâu hơn mức này gần như chắc chắn bệnh nhân đã không quay lại và không còn hữu ích để nhắc. */
const OVERDUE_LOOKBACK_DAYS = 365;

export class PrismaRevisitReminderRepository implements RevisitReminderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listCandidates(clinicDate: string): Promise<RevisitCandidate[]> {
    const lookbackDate = new Date(`${clinicDate}T00:00:00.000Z`);
    lookbackDate.setUTCDate(lookbackDate.getUTCDate() - OVERDUE_LOOKBACK_DAYS);

    const visitsWithRevisit = await this.prisma.visit.findMany({
      // Phiếu đã hủy không còn là lịch tái khám hợp lệ.
      where: { revisitDate: { not: null, gte: lookbackDate }, status: { not: "CANCELLED" } },
      select: { id: true, patientId: true, visitDate: true, revisitDate: true, patient: { select: { id: true, patientCode: true, fullName: true, phoneRaw: true } } },
      orderBy: [{ visitDate: "desc" }],
    });
    if (visitsWithRevisit.length === 0) return [];

    const patientIds = [...new Set(visitsWithRevisit.map((visit) => visit.patientId))];
    const latestVisitByPatient = await this.prisma.visit.groupBy({ by: ["patientId"], where: { patientId: { in: patientIds }, status: { not: "CANCELLED" } }, _max: { visitDate: true } });
    const latestVisitDateByPatient = new Map(latestVisitByPatient.map((row) => [row.patientId, row._max.visitDate]));

    return visitsWithRevisit.map((visit) => {
      const revisitDate = dateOnlyFromDate(visit.revisitDate!);
      const latestVisitDate = latestVisitDateByPatient.get(visit.patientId);
      const hasLaterVisit = latestVisitDate ? dateOnlyFromDate(latestVisitDate) > revisitDate : false;
      return {
        visitId: visit.id,
        patientId: visit.patientId,
        patientCode: visit.patient.patientCode,
        patientName: visit.patient.fullName,
        phoneRaw: visit.patient.phoneRaw,
        visitDate: dateOnlyFromDate(visit.visitDate),
        revisitDate,
        hasLaterVisit,
      };
    });
  }
}
