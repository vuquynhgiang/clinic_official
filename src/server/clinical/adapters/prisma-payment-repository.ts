import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { PaymentDomainError, type PaymentMethodValue } from "../domain/payment-command";

export type PaymentRecord = { id: string; visitId: string; receiptCode: string | null; amount: number; method: PaymentMethodValue; status: "PAID" | "VOIDED"; paidAt: Date; voidedAt: Date | null; voidReason: string | null };

const toRecord = (row: { id: string; visitId: string; receiptCode: string | null; amount: number; method: PaymentMethodValue; status: "PAID" | "VOIDED"; paidAt: Date; voidedAt: Date | null; voidReason: string | null }): PaymentRecord =>
  ({ id: row.id, visitId: row.visitId, receiptCode: row.receiptCode, amount: row.amount, method: row.method, status: row.status, paidAt: row.paidAt, voidedAt: row.voidedAt, voidReason: row.voidReason });

/** Khóa dòng lượt khám để thu/hủy thu tuần tự với hoàn thành, mở lại và hủy phiếu (các thao tác đó cũng khóa dòng này). */
async function lockVisit(transaction: Prisma.TransactionClient, visitId: string) {
  const rows = await transaction.$queryRaw<Array<{ status: string; service_fee: number; visit_code: string | null }>>(Prisma.sql`
    SELECT status::text AS status, service_fee, visit_code FROM clinical_visits WHERE id = ${visitId}::uuid FOR UPDATE
  `);
  if (!rows[0]) throw new PaymentDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  return rows[0];
}

export class PrismaPaymentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Thu đủ một lần: số tiền do backend tính (tiền khám + tiền toa không tính dòng mua ngoài), client chỉ chọn hình thức. Gọi lại cùng khóa trả đúng khoản thu cũ. */
  async collect(visitId: string, actorId: string, idempotencyKey: string, method: PaymentMethodValue): Promise<{ payment: PaymentRecord; replayed: boolean }> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const visit = await lockVisit(transaction, visitId);
        const existingByKey = await transaction.visitPayment.findUnique({ where: { idempotencyKey } });
        if (existingByKey) {
          if (existingByKey.visitId !== visitId || existingByKey.method !== method) throw new PaymentDomainError("CONFLICT", "Khóa idempotency đã được dùng cho thao tác khác.");
          return { payment: toRecord(existingByKey), replayed: true };
        }
        if (visit.status !== "CONFIRMED") throw new PaymentDomainError("CONFLICT", "Chỉ lượt khám đã hoàn thành mới thu tiền được.");
        if (await transaction.visitPayment.findFirst({ where: { visitId, status: "PAID" }, select: { id: true } })) throw new PaymentDomainError("CONFLICT", "Lượt khám này đã thu tiền.");
        const prescription = await transaction.prescription.findUnique({ where: { visitId }, select: { totalAmount: true } });
        const amount = visit.service_fee + (prescription?.totalAmount ?? 0);
        const receiptCode = await allocateDocumentCode(transaction, "PAYMENT", dateOnlyToDate(clinicToday()));
        const created = await transaction.visitPayment.create({ data: { visitId, amount, method, receivedBy: actorId, idempotencyKey, receiptCode } });
        await transaction.auditEvent.create({ data: { actorId, action: "PAYMENT_COLLECTED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visit_code, receiptCode, amount, method } } });
        return { payment: toRecord(created), replayed: false };
      });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2002")) throw new PaymentDomainError("CONFLICT", "Lượt khám này đã thu tiền hoặc yêu cầu đang được xử lý, hãy tải lại.");
      throw error;
    }
  }

  /** Hủy khoản thu đang hiệu lực (giữ dòng, đánh dấu VOIDED kèm lý do). Gọi lại cùng khóa trả đúng kết quả cũ. */
  async voidPayment(visitId: string, actorId: string, idempotencyKey: string, reason: string): Promise<PaymentRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const visit = await lockVisit(transaction, visitId);
      const replay = await transaction.visitPayment.findUnique({ where: { voidKey: idempotencyKey } });
      if (replay) {
        if (replay.visitId !== visitId) throw new PaymentDomainError("CONFLICT", "Khóa idempotency đã được dùng cho lượt khám khác.");
        return toRecord(replay);
      }
      const active = await transaction.visitPayment.findFirst({ where: { visitId, status: "PAID" } });
      if (!active) throw new PaymentDomainError("CONFLICT", "Lượt khám này chưa có khoản thu nào đang hiệu lực.");
      const updated = await transaction.visitPayment.update({ where: { id: active.id }, data: { status: "VOIDED", voidedAt: new Date(), voidedBy: actorId, voidReason: reason, voidKey: idempotencyKey } });
      await transaction.auditEvent.create({ data: { actorId, action: "PAYMENT_VOIDED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visit_code, amount: active.amount, reason } } });
      return toRecord(updated);
    });
  }
}
