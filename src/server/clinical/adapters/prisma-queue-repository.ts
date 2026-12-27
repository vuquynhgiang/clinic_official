import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { clinicDayRange, clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { billedPrescriptionAmount, visitAmountDue } from "@/shared/visit-amount";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";
import type { QueueRepository, QueueTicketRecord } from "../application/queue-service";
import { displayStatus, QueueDomainError, type QueueFlags, type QueueReorderStatus, type WalkInInput } from "../domain/queue-command";

const include = {
  patient: { select: { id: true, patientCode: true, fullName: true, phoneRaw: true } },
  appointment: { select: { appointmentCode: true } },
  visit: { select: { id: true, visitCode: true, status: true, updatedAt: true, serviceFee: true, prescription: { select: { totalAmount: true, billedWithVisit: true } }, paraclinicalOrders: { where: { status: { not: "CANCELLED" as const } }, select: { price: true, status: true, orderedAt: true, prepayRequired: true } }, payments: { where: { status: "PAID" as const }, select: { amount: true, kind: true } } } },
} as const;

type Row = Prisma.QueueTicketGetPayload<{ include: typeof include }>;

function toRecord(row: Row, flags: QueueFlags = {}): QueueTicketRecord {
  const open = row.visit.paraclinicalOrders.filter((order) => order.status === "ORDERED" || order.status === "IN_PROGRESS");
  const paid = row.visit.payments.reduce((total, payment) => total + payment.amount, 0);
  const amountDue = visitAmountDue({ serviceFee: row.visit.serviceFee, prescriptionAmount: billedPrescriptionAmount(row.visit.prescription), paraclinicalAmount: row.visit.paraclinicalOrders.reduce((total, order) => total + order.price, 0) });
  // Đã qua quầy thu ngân: có khoản thu thường (kể cả ghi nợ), hoặc tiền thu trước đã đủ phải thu. Thu trước chưa đủ thì vẫn chờ thu ngân.
  const regularCount = row.visit.payments.filter((payment) => payment.kind === "REGULAR").length;
  const settled = regularCount > 0 || (row.visit.payments.length > 0 && amountDue - paid <= 0);
  const prepayRequired = row.visit.paraclinicalOrders.filter((order) => order.prepayRequired).reduce((total, order) => total + order.price, 0);
  const prepaid = row.visit.payments.filter((payment) => payment.kind === "PARACLINICAL_PREPAY").reduce((total, payment) => total + payment.amount, 0);
  const status = displayStatus(row.status, row.visit.status, { enabled: flags.cashier === true, paid: settled }, { enabled: flags.paraclinical === true, hasOpenOrders: open.length > 0 });
  return { id: row.id, queueDate: row.queueDate, number: row.number, patient: row.patient, appointmentCode: row.appointment?.appointmentCode ?? null, visitId: row.visit.id, visitCode: row.visit.visitCode, status, calledAt: row.calledAt, createdAt: row.createdAt, completedAt: row.status !== "CANCELLED" && row.visit.status === "CONFIRMED" ? row.visit.updatedAt : null, position: row.sortStatus === status ? row.sortPosition : null, regularPaymentCount: regularCount, prepayOutstanding: Math.max(prepayRequired - prepaid, 0), openOrders: open.length, resultedOrders: row.visit.paraclinicalOrders.length - open.length, paraclinicalSince: open.length ? open.reduce((earliest, order) => order.orderedAt < earliest ? order.orderedAt : earliest, open[0].orderedAt) : null, amountDue, paid, paymentCount: row.visit.payments.length, outstanding: amountDue - paid };
}

/** Số thứ tự kế tiếp trong ngày; gọi trong cùng transaction tạo ticket (rollback thì số cũng rollback, UNIQUE(queue_date, number) là lưới an toàn). */
async function allocateNumber(transaction: Prisma.TransactionClient, queueDate: Date): Promise<number> {
  const rows = await transaction.$queryRaw<Array<{ last_number: number }>>(Prisma.sql`
    INSERT INTO "queue_number_sequences" ("queue_date", "last_number") VALUES (${queueDate}, 1)
    ON CONFLICT ("tenant_id", "queue_date") DO UPDATE SET "last_number" = "queue_number_sequences"."last_number" + 1
    RETURNING "last_number"
  `);
  return rows[0].last_number;
}

export class PrismaQueueRepository implements QueueRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(queueDate: Date, flags: QueueFlags = {}) {
    const rows = await this.prisma.queueTicket.findMany({ where: { queueDate }, include, orderBy: { number: "asc" } });
    return rows.map((row) => toRecord(row, flags));
  }

  async reorder(status: QueueReorderStatus, ids: string[], flags: QueueFlags) {
    await this.prisma.$transaction(async (transaction) => {
      const rows = await transaction.queueTicket.findMany({ where: { id: { in: ids } }, include });
      const mismatch = rows.length !== ids.length || rows.some((row) => toRecord(row, flags).status !== status);
      // Phòng chờ vừa đổi (có người gọi số, thu tiền...): để client tải lại thay vì ghi thứ tự lên danh sách đã cũ.
      if (mismatch) throw new QueueDomainError("CONFLICT", "Phòng chờ vừa thay đổi. Hãy tải lại rồi sắp xếp lại.");
      for (const [index, id] of ids.entries()) await transaction.queueTicket.update({ where: { id }, data: { sortStatus: status, sortPosition: index + 1 } });
    });
  }

  /** Bệnh nhân đã có số đang chờ/đang khám trong ngày (lượt khám còn DRAFT) thì không cấp thêm số. */
  private async activeTicketToday(transaction: Prisma.TransactionClient, patientId: string, queueDate: Date) {
    return transaction.queueTicket.findFirst({ where: { patientId, queueDate, status: { in: ["WAITING", "IN_PROGRESS"] }, visit: { status: "DRAFT" } }, select: { number: true } });
  }

  private async issue(transaction: Prisma.TransactionClient, args: { patientId: string; queueDate: Date; actorId: string; appointmentId?: string; reason?: string; idempotencyKey?: string; requestHash?: string }) {
    const number = await allocateNumber(transaction, args.queueDate);
    const visitCode = await allocateDocumentCode(transaction, "VISIT", args.queueDate);
    const visit = await transaction.visit.create({ data: { visitCode, patientId: args.patientId, visitDate: args.queueDate, createdBy: args.actorId, reasonForVisit: args.reason ?? "", prescription: { create: { status: "DRAFT", totalAmount: 0 } } } });
    const ticket = await transaction.queueTicket.create({
      data: { queueDate: args.queueDate, number, patientId: args.patientId, appointmentId: args.appointmentId, visitId: visit.id, createdBy: args.actorId, idempotencyKey: args.idempotencyKey, requestHash: args.requestHash },
      include,
    });
    await transaction.auditEvent.create({ data: { actorId: args.actorId, action: "QUEUE_TICKET_ISSUED", objectType: "QueueTicket", objectId: ticket.id, metadata: { ticketId: ticket.id, number, patientId: args.patientId, visitId: visit.id, appointmentId: args.appointmentId ?? null } } });
    return toRecord(ticket);
  }

  async arrive(appointmentId: string, actorId: string, now: Date) {
    return this.prisma.$transaction(async (transaction) => {
      const appointment = await transaction.appointment.findUnique({ where: { id: appointmentId }, include: { patient: { select: { active: true } } } });
      if (!appointment) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy lịch hẹn.");
      const existing = async () => {
        const ticket = await transaction.queueTicket.findUnique({ where: { appointmentId }, include });
        return ticket ? { ticket: toRecord(ticket), replayed: true } : null;
      };
      if (appointment.status === "ARRIVED") {
        const replay = await existing();
        if (replay) return replay;
      }
      if (appointment.status !== "BOOKED") throw new QueueDomainError("CONFLICT", "Chỉ ghi nhận đến cho lịch hẹn đang ở trạng thái đã đặt.");
      const queueDate = dateOnlyToDate(clinicToday(now));
      if (clinicToday(appointment.scheduledAt) !== clinicToday(now)) throw new QueueDomainError("VALIDATION_ERROR", "Chỉ ghi nhận đến cho lịch hẹn của hôm nay. Hãy đổi giờ hẹn trước.");
      if (!appointment.patient.active) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân đang hoạt động.");
      // Điều kiện status trong WHERE: hai người bấm "Đã đến" cùng lúc thì chỉ một bên cấp số; bên còn lại nhận lại đúng ticket đó.
      const claimed = await transaction.appointment.updateMany({ where: { id: appointmentId, status: "BOOKED" }, data: { status: "ARRIVED" } });
      if (claimed.count === 0) {
        const replay = await existing();
        if (replay) return replay;
        throw new QueueDomainError("CONFLICT", "Lịch hẹn đã được xử lý.");
      }
      // Kiểm tra trùng số SAU khi giành quyền xử lý lịch hẹn: bên thua cuộc đua phải nhận lại ticket của bên thắng (replay), không bị báo trùng.
      // Ném lỗi ở đây thì cả transaction rollback, lịch hẹn vẫn là BOOKED.
      const active = await this.activeTicketToday(transaction, appointment.patientId, queueDate);
      if (active) throw new QueueDomainError("CONFLICT", `Bệnh nhân đã có số thứ tự ${active.number} hôm nay.`, { number: active.number });
      const ticket = await this.issue(transaction, { patientId: appointment.patientId, queueDate, actorId, appointmentId, reason: appointment.reason });
      await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_ARRIVED", objectType: "Appointment", objectId: appointmentId, metadata: { appointmentId, ticketId: ticket.id, visitId: ticket.visitId } } });
      return { ticket, replayed: false };
    });
  }

  async walkIn(input: WalkInInput, actorId: string, idempotencyKey: string, requestHash: string, now: Date) {
    const replay = async () => {
      const existing = await this.prisma.queueTicket.findUnique({ where: { idempotencyKey }, include });
      if (!existing) return null;
      if (existing.requestHash !== requestHash) throw new QueueDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
      return { ticket: toRecord(existing), replayed: true };
    };
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.queueTicket.findUnique({ where: { idempotencyKey }, include });
        if (existing) {
          if (existing.requestHash !== requestHash) throw new QueueDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
          return { ticket: toRecord(existing), replayed: true };
        }
        const patient = await transaction.patient.findFirst({ where: { id: input.patientId, active: true }, select: { id: true } });
        if (!patient) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân đang hoạt động.");
        const queueDate = dateOnlyToDate(clinicToday(now));
        const active = await this.activeTicketToday(transaction, input.patientId, queueDate);
        if (active) throw new QueueDomainError("CONFLICT", `Bệnh nhân đã có số thứ tự ${active.number} hôm nay.`, { number: active.number });
        // D62: bệnh nhân có lịch Đã đặt hôm nay mà lễ tân lấy số vãng lai thì gắn lịch sớm nhất vào số (như bấm "đến"), để lịch không treo.
        const { start, end } = clinicDayRange(clinicToday(now));
        const booked = await transaction.appointment.findFirst({ where: { patientId: input.patientId, status: "BOOKED", scheduledAt: { gte: start, lt: end } }, orderBy: [{ scheduledAt: "asc" }, { appointmentCode: "asc" }], select: { id: true, reason: true } });
        const claimed = booked ? (await transaction.appointment.updateMany({ where: { id: booked.id, status: "BOOKED" }, data: { status: "ARRIVED" } })).count === 1 : false;
        const ticket = await this.issue(transaction, { patientId: input.patientId, queueDate, actorId, idempotencyKey, requestHash, ...(claimed && booked ? { appointmentId: booked.id, reason: booked.reason } : {}) });
        if (claimed && booked) await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_ARRIVED", objectType: "Appointment", objectId: booked.id, metadata: { appointmentId: booked.id, ticketId: ticket.id, visitId: ticket.visitId, via: "WALK_IN" } } });
        return { ticket, replayed: false };
      });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2002")) throw error;
      const replayed = await replay();
      if (!replayed) throw error;
      return replayed;
    }
  }

  async call(id: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const found = await transaction.queueTicket.findUnique({ where: { id }, select: { id: true } });
      if (!found) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy số thứ tự.");
      const updated = await transaction.queueTicket.updateMany({ where: { id, status: "WAITING", visit: { status: "DRAFT" } }, data: { status: "IN_PROGRESS", calledAt: new Date() } });
      if (updated.count === 0) throw new QueueDomainError("CONFLICT", "Chỉ gọi được số đang chờ.");
      await transaction.auditEvent.create({ data: { actorId, action: "QUEUE_TICKET_CALLED", objectType: "QueueTicket", objectId: id, metadata: { ticketId: id } } });
      return toRecord(await transaction.queueTicket.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async uncall(id: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const found = await transaction.queueTicket.findUnique({ where: { id }, select: { id: true } });
      if (!found) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy số thứ tự.");
      // Thứ tự kéo thả của cột cũ bỏ đi: thẻ về cuối cột chờ khám theo số, không chen lên trước người đang chờ.
      const updated = await transaction.queueTicket.updateMany({
        where: { id, status: "IN_PROGRESS", visit: { status: "DRAFT", paraclinicalOrders: { none: {} } } },
        data: { status: "WAITING", calledAt: null, sortStatus: null, sortPosition: null },
      });
      if (updated.count === 0) throw new QueueDomainError("CONFLICT", "Chỉ hoàn gọi được số đang khám, phiếu còn nháp và chưa có chỉ định cận lâm sàng.");
      await transaction.auditEvent.create({ data: { actorId, action: "QUEUE_TICKET_UNCALLED", objectType: "QueueTicket", objectId: id, metadata: { ticketId: id } } });
      return toRecord(await transaction.queueTicket.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async cancel(id: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const found = await transaction.queueTicket.findUnique({ where: { id }, select: { id: true } });
      if (!found) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy số thứ tự.");
      // Còn chỉ định cận lâm sàng chưa có kết quả thì hủy chỉ định trước: không để chỉ định mồ côi trên màn làm việc của kỹ thuật viên.
      const openOrders = await transaction.paraclinicalOrder.count({ where: { visit: { queueTicket: { id } }, status: { in: ["ORDERED", "IN_PROGRESS"] } } });
      if (openOrders > 0) throw new QueueDomainError("CONFLICT", `Còn ${openOrders} chỉ định cận lâm sàng chưa có kết quả. Hãy hủy chỉ định trước khi hủy số.`);
      // Đã thu trước tiền cận lâm sàng thì hủy khoản thu trước khi hủy số.
      const paidCount = await transaction.visitPayment.count({ where: { visit: { queueTicket: { id }, status: "DRAFT" }, status: "PAID" } });
      if (paidCount > 0) throw new QueueDomainError("CONFLICT", "Lượt khám đã thu tiền. Hãy hủy khoản thu trước khi hủy số.");
      const updated = await transaction.queueTicket.updateMany({ where: { id, status: { in: ["WAITING", "IN_PROGRESS"] }, visit: { status: "DRAFT" } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      if (updated.count === 0) throw new QueueDomainError("CONFLICT", "Chỉ hủy được số đang chờ hoặc đang khám.");
      // Lượt khám nháp sinh cùng số vẫn còn trong danh sách phiếu khám. Nếu chưa ai nhập gì (không nội dung khám, toa, ảnh, vị trí, chỉ định cận lâm sàng, phí, ngày
      // tái khám; lý do khám chỉ là lý do hẹn sao chép sang) thì hủy luôn lượt khám đó để không để lại phiếu rác. Điều kiện nằm trong WHERE của
      // một câu UPDATE duy nhất: bác sĩ vừa nhập nội dung thì không khớp và phiếu được giữ nguyên.
      const ticket = await transaction.queueTicket.findUniqueOrThrow({ where: { id }, select: { visitId: true, appointment: { select: { reason: true } } } });
      const emptyDraft = await transaction.visit.updateMany({
        where: {
          id: ticket.visitId, status: "DRAFT", symptoms: "", examFindings: "", diagnosis: "", conclusion: "", recommendation: "", serviceFee: 0, revisitDate: null,
          OR: [{ reasonForVisit: "" }, ...(ticket.appointment?.reason ? [{ reasonForVisit: ticket.appointment.reason }] : [])],
          attachments: { none: {} }, bodySites: { none: {} }, paraclinicalOrders: { none: {} }, prescription: { is: { lines: { none: {} } } },
        },
        data: { status: "CANCELLED", cancelReason: "Hủy số thứ tự khi chưa khám.", cancelledAt: new Date(), cancelledBy: actorId },
      });
      if (emptyDraft.count > 0) await transaction.prescription.updateMany({ where: { visitId: ticket.visitId }, data: { status: "CANCELLED" } });
      await transaction.auditEvent.create({ data: { actorId, action: "QUEUE_TICKET_CANCELLED", objectType: "QueueTicket", objectId: id, metadata: { ticketId: id, visitId: ticket.visitId, emptyDraftVisitCancelled: emptyDraft.count > 0 } } });
      return toRecord(await transaction.queueTicket.findUniqueOrThrow({ where: { id }, include }));
    });
  }

  async markNoShow(appointmentId: string, actorId: string) {
    await this.prisma.$transaction(async (transaction) => {
      const found = await transaction.appointment.findUnique({ where: { id: appointmentId }, select: { id: true } });
      if (!found) throw new QueueDomainError("NOT_FOUND", "Không tìm thấy lịch hẹn.");
      const updated = await transaction.appointment.updateMany({ where: { id: appointmentId, status: "BOOKED" }, data: { status: "NO_SHOW" } });
      if (updated.count === 0) throw new QueueDomainError("CONFLICT", "Chỉ đánh dấu vắng cho lịch hẹn đang ở trạng thái đã đặt.");
      await transaction.auditEvent.create({ data: { actorId, action: "APPOINTMENT_NO_SHOW", objectType: "Appointment", objectId: appointmentId, metadata: { appointmentId } } });
    });
  }
}
