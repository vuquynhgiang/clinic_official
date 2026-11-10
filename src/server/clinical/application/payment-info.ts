import type { PrismaClient } from "@/generated/prisma/client";
import { isCashierStageActive } from "@/server/settings/application/settings-service";

export type VisitPaymentInfo = { cashierEnabled: boolean; payment: { amount: number; method: "CASH" | "TRANSFER" | "CARD"; paidAt: string } | null };

/** Trạng thái thu tiền của một lượt khám để hiện ở màn chi tiết; `payment` là khoản thu đang hiệu lực. */
export async function getVisitPaymentInfo(prisma: PrismaClient, visitId: string): Promise<VisitPaymentInfo> {
  const cashierEnabled = await isCashierStageActive(prisma);
  if (!cashierEnabled) return { cashierEnabled, payment: null };
  const row = await prisma.visitPayment.findFirst({ where: { visitId, status: "PAID" }, select: { amount: true, method: true, paidAt: true } });
  return { cashierEnabled, payment: row ? { amount: row.amount, method: row.method, paidAt: row.paidAt.toISOString() } : null };
}
