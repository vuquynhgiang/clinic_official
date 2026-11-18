import type { Prisma, PrismaClient } from "@/generated/prisma/client";

type Client = Prisma.TransactionClient | PrismaClient;
export type OutboxEntityType = "VISIT" | "SALE";

/**
 * Ghi một dòng "đối tượng này vừa đổi" vào hàng đợi gửi sang app bệnh nhân. Gọi bên trong transaction của nghiệp vụ gốc nên không bao
 * giờ có chuyện nghiệp vụ thành công mà sự kiện mất (hoặc ngược lại). Chỉ ghi khi kết nối đang bật và bệnh nhân đã có liên kết còn hiệu
 * lực; bệnh nhân liên kết sau thì lịch sử được đẩy bù lúc nhận liên kết (xem `backfillPatient`).
 */
export async function enqueuePatientAppChange(client: Client, patientId: string, entityType: OutboxEntityType, entityId: string): Promise<void> {
  const state = await client.patientAppSyncState.findUnique({ where: { id: 1 }, select: { enabled: true } });
  if (!state?.enabled) return;
  const linked = await client.patientAppLink.findFirst({ where: { patientId, status: "LINKED" }, select: { linkId: true } });
  if (!linked) return;
  await client.patientAppOutbox.create({ data: { patientId, entityType, entityId } });
}

/** Bệnh nhân vừa xác nhận liên kết: đẩy bù toàn bộ lịch sử đã chốt (phiếu khám hoàn thành và mọi phiếu bán thuốc, kể cả đã hủy). */
export async function backfillPatient(client: Client, patientId: string): Promise<number> {
  const allVisits = await client.visit.findMany({ where: { patientId }, select: { id: true, status: true } });
  const visits = allVisits.filter((visit) => visit.status === "CONFIRMED");
  const sales = await client.pharmacySale.findMany({ where: { visitId: { in: allVisits.map((visit) => visit.id) } }, select: { id: true } });
  const rows = [
    ...visits.map((visit) => ({ patientId, entityType: "VISIT", entityId: visit.id })),
    ...sales.map((sale) => ({ patientId, entityType: "SALE", entityId: sale.id })),
  ];
  if (rows.length > 0) await client.patientAppOutbox.createMany({ data: rows });
  return rows.length;
}
