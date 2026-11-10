import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { visitAmountDue } from "@/shared/visit-amount";
import { PaymentDomainError, type PaymentMethodValue } from "../domain/payment-command";

export type PaymentRecord = { id: string; visitId: string; receiptCode: string | null; amount: number; method: PaymentMethodValue | null; note: string | null; status: "PAID" | "VOIDED"; paidAt: Date; voidedAt: Date | null; voidReason: string | null };
/** Tình hình thu của lượt khám sau thao tác: tiền phải thu, đã thu (tổng khoản `PAID`) và còn nợ; đều tính ra. */
export type PaymentSummary = { due: number; paid: number; outstanding: number };
export type CollectInput = { method?: PaymentMethodValue; amount?: number; leaveDebt?: boolean; note?: string };

type Row = { id: string; visitId: string; receiptCode: string | null; amount: number; method: PaymentMethodValue | null; note: string | null; status: "PAID" | "VOIDED"; paidAt: Date; voidedAt: Date | null; voidReason: string | null };
const toRecord = (row: Row): PaymentRecord => ({ id: row.id, visitId: row.visitId, receiptCode: row.receiptCode, amount: row.amount, method: row.method, note: row.note, status: row.status, paidAt: row.paidAt, voidedAt: row.voidedAt, voidReason: row.voidReason });

/** Khóa dòng lượt khám để thu/hủy thu tuần tự với hoàn thành, mở lại và hủy phiếu (các thao tác đó cũng khóa dòng này). */
async function lockVisit(transaction: Prisma.TransactionClient, visitId: string) {
  const rows = await transaction.$queryRaw<Array<{ status: string; service_fee: number; visit_code: string | null }>>(Prisma.sql`
    SELECT status::text AS status, service_fee, visit_code FROM clinical_visits WHERE id = ${visitId}::uuid FOR UPDATE
  `);
  if (!rows[0]) throw new PaymentDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  return rows[0];
}

/** Tiền phải thu = tiền khám + tiền toa (toa đã loại dòng mua ngoài); đã thu = tổng khoản đang hiệu lực. */
async function summarize(transaction: Prisma.TransactionClient, visitId: string, serviceFee: number): Promise<PaymentSummary & { count: number }> {
  const prescription = await transaction.prescription.findUnique({ where: { visitId }, select: { totalAmount: true } });
  const sum = await transaction.visitPayment.aggregate({ where: { visitId, status: "PAID" }, _sum: { amount: true }, _count: true });
  const due = visitAmountDue({ serviceFee, prescriptionAmount: prescription?.totalAmount ?? 0 });
  const paid = sum._sum.amount ?? 0;
  return { due, paid, outstanding: due - paid, count: sum._count };
}

export class PrismaPaymentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Ghi một khoản thu. Số tiền mặc định là phần còn phải thu; thu thấp hơn ở lần đầu cần `leaveDebt` (ghi nợ phần còn lại), 0 đồng là ghi nợ
   * toàn bộ (cần `leaveDebt` và `note`). Các lần thu nợ sau không được vượt phần còn nợ. Gọi lại cùng khóa trả đúng khoản cũ.
   */
  async collect(visitId: string, actorId: string, idempotencyKey: string, input: CollectInput): Promise<{ payment: PaymentRecord; summary: PaymentSummary; replayed: boolean }> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const visit = await lockVisit(transaction, visitId);
        const state = await summarize(transaction, visitId, visit.service_fee);
        const existingByKey = await transaction.visitPayment.findUnique({ where: { idempotencyKey } });
        if (existingByKey) {
          const sameMethod = input.method === undefined || input.method === existingByKey.method;
          const sameAmount = input.amount === undefined || input.amount === existingByKey.amount;
          if (existingByKey.visitId !== visitId || !sameMethod || !sameAmount) throw new PaymentDomainError("CONFLICT", "Khóa idempotency đã được dùng cho thao tác khác.");
          return { payment: toRecord(existingByKey), summary: state, replayed: true };
        }
        if (visit.status !== "CONFIRMED") throw new PaymentDomainError("CONFLICT", "Chỉ lượt khám đã hoàn thành mới thu tiền được.");
        // Phiếu miễn phí (phải thu 0 đồng) vẫn cần một lần xác nhận ở quầy để rời cột Chờ thu ngân.
        const free = state.due === 0 && state.count === 0;
        if (state.outstanding <= 0 && !free) throw new PaymentDomainError("CONFLICT", "Lượt khám này đã thu đủ.");
        const amount = input.amount ?? state.outstanding;
        if (amount > state.outstanding) throw new PaymentDomainError("VALIDATION_ERROR", `Số tiền vượt quá phần còn phải thu (${state.outstanding.toLocaleString("vi-VN")} đ).`);
        const note = input.note?.trim() || null;
        if (free) {
          if (amount !== 0 || input.method) throw new PaymentDomainError("VALIDATION_ERROR", "Phiếu không có khoản phải thu: chỉ xác nhận 0 đồng, không có hình thức thanh toán.");
        } else if (amount === 0) {
          if (state.count > 0 || input.leaveDebt !== true) throw new PaymentDomainError("VALIDATION_ERROR", "Ghi nợ toàn bộ chỉ làm được ở lần đầu và cần xác nhận ghi nợ.");
          if (!note) throw new PaymentDomainError("VALIDATION_ERROR", "Nhập lý do ghi nợ toàn bộ.");
          if (input.method) throw new PaymentDomainError("VALIDATION_ERROR", "Ghi nợ toàn bộ không có hình thức thanh toán.");
        } else {
          if (!input.method) throw new PaymentDomainError("VALIDATION_ERROR", "Chọn hình thức thanh toán.");
          if (amount < state.outstanding && state.count === 0 && input.leaveDebt !== true) throw new PaymentDomainError("VALIDATION_ERROR", "Số tiền thấp hơn số phải thu. Xác nhận ghi nợ phần còn lại để tiếp tục.");
        }
        const receiptCode = amount > 0 ? await allocateDocumentCode(transaction, "PAYMENT", dateOnlyToDate(clinicToday())) : null;
        const created = await transaction.visitPayment.create({ data: { visitId, amount, method: amount > 0 ? input.method : null, note, receivedBy: actorId, idempotencyKey, receiptCode } });
        const summary = { due: state.due, paid: state.paid + amount, outstanding: state.outstanding - amount };
        await transaction.auditEvent.create({ data: { actorId, action: "PAYMENT_COLLECTED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visit_code, receiptCode, amount, method: created.method, outstandingAfter: summary.outstanding, note } } });
        return { payment: toRecord(created), summary, replayed: false };
      });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2002")) throw new PaymentDomainError("CONFLICT", "Yêu cầu đang được xử lý hoặc đã trùng, hãy tải lại.");
      throw error;
    }
  }

  /** Hủy một khoản thu đang hiệu lực (giữ dòng, đánh dấu VOIDED kèm lý do). Lượt khám có nhiều khoản thì phải chỉ rõ `paymentId`. Gọi lại cùng khóa trả đúng kết quả cũ. */
  async voidPayment(visitId: string, actorId: string, idempotencyKey: string, reason: string, paymentId?: string): Promise<{ payment: PaymentRecord; summary: PaymentSummary }> {
    return this.prisma.$transaction(async (transaction) => {
      const visit = await lockVisit(transaction, visitId);
      const replay = await transaction.visitPayment.findUnique({ where: { voidKey: idempotencyKey } });
      if (replay) {
        if (replay.visitId !== visitId) throw new PaymentDomainError("CONFLICT", "Khóa idempotency đã được dùng cho lượt khám khác.");
        return { payment: toRecord(replay), summary: await summarize(transaction, visitId, visit.service_fee) };
      }
      const actives = await transaction.visitPayment.findMany({ where: { visitId, status: "PAID" }, orderBy: { paidAt: "asc" } });
      if (actives.length === 0) throw new PaymentDomainError("CONFLICT", "Lượt khám này chưa có khoản thu nào đang hiệu lực.");
      const target = paymentId ? actives.find((item) => item.id === paymentId) : actives.length === 1 ? actives[0] : undefined;
      if (!target) throw new PaymentDomainError(paymentId ? "NOT_FOUND" : "VALIDATION_ERROR", paymentId ? "Không tìm thấy khoản thu đang hiệu lực này." : "Lượt khám có nhiều khoản thu, hãy chọn khoản cần hủy.");
      const updated = await transaction.visitPayment.update({ where: { id: target.id }, data: { status: "VOIDED", voidedAt: new Date(), voidedBy: actorId, voidReason: reason, voidKey: idempotencyKey } });
      await transaction.auditEvent.create({ data: { actorId, action: "PAYMENT_VOIDED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visit_code, receiptCode: target.receiptCode, amount: target.amount, reason } } });
      return { payment: toRecord(updated), summary: await summarize(transaction, visitId, visit.service_fee) };
    });
  }
}
