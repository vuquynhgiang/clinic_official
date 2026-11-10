import type { Prisma, PrismaClient } from "@/generated/prisma/client";

/** Tổng giá các chỉ định cận lâm sàng chưa hủy của một lượt khám (khoản thứ ba của tiền phải thu, xem visitAmountDue). */
export async function sumParaclinicalAmount(client: PrismaClient | Prisma.TransactionClient, visitId: string): Promise<number> {
  const result = await client.paraclinicalOrder.aggregate({ where: { visitId, status: { not: "CANCELLED" } }, _sum: { price: true } });
  return result._sum.price ?? 0;
}
