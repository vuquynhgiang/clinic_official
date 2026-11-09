import type { PrismaClient } from "@/generated/prisma/client";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";
import type { AppointmentRecord, AppointmentRepository, AppointmentResult } from "../application/appointment-service";
import { AppointmentDomainError, type AppointmentFilter, type AppointmentInput, type AppointmentUpdate } from "../domain/appointment-command";

const include = { patient: { select: { id: true, patientCode: true, fullName: true, phoneRaw: true } } } as const;

type Row = Awaited<ReturnType<PrismaClient["appointment"]["findFirstOrThrow"]>> & { patient: { id: string; patientCode: string; fullName: string; phoneRaw: string | null } };

function toRecord(row: Row): AppointmentRecord {
  return { id: row.id, appointmentCode: row.appointmentCode, patientId: row.patientId, patient: row.patient, scheduledAt: row.scheduledAt, durationMinutes: row.durationMinutes, reason: row.reason, status: row.status, cancelReason: row.cancelReason, cancelledAt: row.cancelledAt };
}

/** Mã lịch hẹn theo ngày nghiệp vụ của giờ hẹn (giờ phòng khám), không theo ngày UTC. */
function appointmentCodeDate(scheduledAt: Date): Date {
  return dateOnlyToDate(clinicToday(scheduledAt));
}

export class PrismaAppointmentRepository implements AppointmentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: AppointmentFilter) {
    const rows = await this.prisma.appointment.findMany({
      where: {
        scheduledAt: { gte: filter.from, lt: filter.to },
        ...(filter.patientId ? { patientId: filter.patientId } : {}),
        ...(filter.status.length > 0 ? { status: { in: filter.status } } : {}),
        ...(filter.search ? { OR: [
          { appointmentCode: { contains: filter.search, mode: "insensitive" as const } },
          { patient: { patientCode: { contains: filter.search, mode: "insensitive" as const } } },
          { patient: { fullName: { contains: filter.search, mode: "insensitive" as const } } },
          { patient: { phoneRaw: { contains: filter.search, mode: "insensitive" as const } } },
        ] } : {}),
      },
      include, orderBy: [{ scheduledAt: "asc" }, { appointmentCode: "asc" }],
    });
    return rows.map(toRecord);
  }

  async findById(id: string) {
    const row = await this.prisma.appointment.findUnique({ where: { id }, include });
    return row ? toRecord(row) : null;
  }

  private async overlaps(database: Pick<PrismaClient, "appointment">, patientId: string, scheduledAt: Date, durationMinutes: number, excludeId?: string) {
    const end = new Date(scheduledAt.getTime() + durationMinutes * 60_000);
    // Lịch khác chồng khung [scheduledAt, end): bắt đầu trước khi lịch này kết thúc và kết thúc sau khi lịch này bắt đầu.
    const candidates = await database.appointment.findMany({
      where: { patientId, status: "BOOKED", ...(excludeId ? { id: { not: excludeId } } : {}), scheduledAt: { lt: end, gt: new Date(scheduledAt.getTime() - 480 * 60_000) } },
      select: { id: true, appointmentCode: true, scheduledAt: true, durationMinutes: true },
    });
    return candidates.filter((other) => other.scheduledAt.getTime() + other.durationMinutes * 60_000 > scheduledAt.getTime()).map(({ id, appointmentCode, scheduledAt: at }) => ({ id, appointmentCode, scheduledAt: at }));
  }

  async create(input: AppointmentInput, actorId: string, idempotencyKey: string, requestHash: string): Promise<AppointmentResult> {
    const replay = async (): Promise<AppointmentResult | null> => {
      const existing = await this.prisma.appointmentCreateRequest.findUnique({ where: { idempotencyKey }, include: { appointment: { include } } });
      if (!existing) return null;
      if (existing.requestHash !== requestHash) throw new AppointmentDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
      return { item: toRecord(existing.appointment), overlaps: [] };
    };
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const replayed = await replay();
        if (replayed) return replayed;
        const patient = await transaction.patient.findFirst({ where: { id: input.patientId, active: true }, select: { id: true } });
        if (!patient) throw new AppointmentDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân đang hoạt động.");
        const appointmentCode = await allocateDocumentCode(transaction, "APPOINTMENT", appointmentCodeDate(input.scheduledAt));
        const row = await transaction.appointment.create({ data: { appointmentCode, patientId: input.patientId, scheduledAt: input.scheduledAt, durationMinutes: input.durationMinutes, reason: input.reason, createdBy: actorId }, include });
        await transaction.appointmentCreateRequest.create({ data: { idempotencyKey, requestHash, appointmentId: row.id } });
        await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_CREATED", objectType: "Appointment", objectId: row.id, metadata: { appointmentId: row.id, patientId: row.patientId, scheduledAt: row.scheduledAt.toISOString() } } });
        return { item: toRecord(row), overlaps: await this.overlaps(transaction, row.patientId, row.scheduledAt, row.durationMinutes, row.id) };
      });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2002")) throw error;
      const replayed = await replay();
      if (!replayed) throw error;
      return replayed;
    }
  }

  async update(id: string, input: AppointmentUpdate, actorId: string): Promise<AppointmentResult> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.appointment.findUnique({ where: { id }, include });
      if (!current) throw new AppointmentDomainError("NOT_FOUND", "Không tìm thấy lịch hẹn.");
      const data = { ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}), ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}), ...(input.reason !== undefined ? { reason: input.reason } : {}) };
      // Điều kiện status trong WHERE: hai người sửa/hủy cùng lúc thì chỉ một bên thắng, bên còn lại nhận CONFLICT.
      const updated = await transaction.appointment.updateMany({ where: { id, status: "BOOKED" }, data });
      if (updated.count === 0) throw new AppointmentDomainError("CONFLICT", "Chỉ sửa được lịch hẹn đang ở trạng thái đã đặt.");
      const row = await transaction.appointment.findUniqueOrThrow({ where: { id }, include });
      await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_UPDATED", objectType: "Appointment", objectId: id, metadata: { appointmentId: id, fields: Object.keys(data), previousScheduledAt: current.scheduledAt.toISOString() } } });
      return { item: toRecord(row), overlaps: await this.overlaps(transaction, row.patientId, row.scheduledAt, row.durationMinutes, id) };
    });
  }

  async cancel(id: string, reason: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const exists = await transaction.appointment.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw new AppointmentDomainError("NOT_FOUND", "Không tìm thấy lịch hẹn.");
      const updated = await transaction.appointment.updateMany({ where: { id, status: "BOOKED" }, data: { status: "CANCELLED", cancelReason: reason, cancelledAt: new Date() } });
      if (updated.count === 0) throw new AppointmentDomainError("CONFLICT", "Chỉ hủy được lịch hẹn đang ở trạng thái đã đặt.");
      await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_CANCELLED", objectType: "Appointment", objectId: id, metadata: { appointmentId: id, reason } } });
      return toRecord(await transaction.appointment.findUniqueOrThrow({ where: { id }, include }));
    });
  }
}
