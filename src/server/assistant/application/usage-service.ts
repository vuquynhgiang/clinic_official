import type { PrismaClient } from "@/generated/prisma/client";
import { OUTPUT_TOKEN_WEIGHT, roundCredits, TOKENS_PER_CREDIT, type AssistantUsageSummary } from "@/shared/assistant-credits";
import { clinicToday } from "@/shared/clinic-date";

/** Hạn mức credit mỗi tháng của mỗi tài khoản do chủ phòng khám đặt ở Thông tin doanh nghiệp; null = không giới hạn. */
export async function getCreditLimit(prisma: PrismaClient): Promise<number | null> {
  return (await prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { assistantMonthlyCredits: true } }))?.assistantMonthlyCredits ?? null;
}

/** Đầu tháng và đầu tháng sau theo giờ phòng khám (Asia/Ho_Chi_Minh không có giờ mùa hè nên offset cố định +07:00). */
export function creditPeriod(now: Date): { start: Date; resetsOn: string } {
  const [year, month] = clinicToday(now).split("-").map(Number) as [number, number];
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const pad = (value: number) => String(value).padStart(2, "0");
  return { start: new Date(`${year}-${pad(month)}-01T00:00:00+07:00`), resetsOn: `${next.year}-${pad(next.month)}-01` };
}

export async function getUsageSummary(prisma: PrismaClient, doctorId: string, limit: number | null, now = new Date()): Promise<AssistantUsageSummary> {
  const { start, resetsOn } = creditPeriod(now);
  const sum = await prisma.assistantUsage.aggregate({ where: { doctorId, createdAt: { gte: start } }, _sum: { inputTokens: true, outputTokens: true } });
  const raw = ((sum._sum.inputTokens ?? 0) + OUTPUT_TOKEN_WEIGHT * (sum._sum.outputTokens ?? 0)) / TOKENS_PER_CREDIT;
  const remainingRaw = limit === null ? null : Math.max(0, limit - raw);
  return { used: roundCredits(raw), limit, remaining: remainingRaw === null ? null : roundCredits(remainingRaw), exhausted: limit !== null && raw >= limit, resetsOn };
}

export async function recordUsage(prisma: PrismaClient, entry: { doctorId: string; conversationId: string | null; provider: string; inputTokens: number; outputTokens: number }): Promise<void> {
  if (entry.inputTokens <= 0 && entry.outputTokens <= 0) return;
  await prisma.assistantUsage.create({ data: entry });
}
