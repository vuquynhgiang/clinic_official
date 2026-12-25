import type { PrismaClient } from "@/generated/prisma/client";
import { billedPrescriptionAmount, visitAmountDue } from "@/shared/visit-amount";
import { sumParaclinicalAmount } from "./paraclinical-amount";
import { prepaySituation } from "../adapters/prisma-payment-repository";
import { isCashierStageActive, isVisitPaymentActive } from "@/server/settings/application/settings-service";

/** `cashierEnabled`: có chặng Thu ngân riêng (cột Chờ thu ngân). `paymentEnabled`: thu được trên phiếu (chặng Thu ngân hoặc Express, D53). */
export type VisitPaymentInfo = { cashierEnabled: boolean; paymentEnabled: boolean; due: number; paid: number; outstanding: number; payments: Array<{ id: string; receiptCode: string | null; amount: number; method: "CASH" | "TRANSFER" | "CARD" | null; kind: "REGULAR" | "PARACLINICAL_PREPAY"; note: string | null; paidAt: string }>; prepay: { required: number; paid: number; outstanding: number } };

/** Tình hình thu tiền của một lượt khám để hiện ở màn chi tiết; `payments` là các khoản thu đang hiệu lực, cũ trước. */
export async function getVisitPaymentInfo(prisma: PrismaClient, visitId: string): Promise<VisitPaymentInfo> {
  const [cashierEnabled, paymentEnabled] = await Promise.all([isCashierStageActive(prisma), isVisitPaymentActive(prisma)]);
  const empty = { cashierEnabled, paymentEnabled, due: 0, paid: 0, outstanding: 0, payments: [], prepay: { required: 0, paid: 0, outstanding: 0 } };
  if (!paymentEnabled) return empty;
  const [visit, rows] = await Promise.all([
    prisma.visit.findUnique({ where: { id: visitId }, select: { serviceFee: true, prescription: { select: { totalAmount: true, billedWithVisit: true } } } }),
    prisma.visitPayment.findMany({ where: { visitId, status: "PAID" }, orderBy: [{ paidAt: "asc" }, { id: "asc" }], select: { id: true, receiptCode: true, amount: true, method: true, kind: true, note: true, paidAt: true } }),
  ]);
  if (!visit) return empty;
  const due = visitAmountDue({ serviceFee: visit.serviceFee, prescriptionAmount: billedPrescriptionAmount(visit.prescription), paraclinicalAmount: await sumParaclinicalAmount(prisma, visitId) });
  const paid = rows.reduce((total, row) => total + row.amount, 0);
  return { cashierEnabled, paymentEnabled, due, paid, outstanding: due - paid, payments: rows.map((row) => ({ ...row, paidAt: row.paidAt.toISOString() })), prepay: await prepaySituation(prisma, visitId) };
}
