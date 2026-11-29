import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { ParaclinicalDomainError } from "../domain/paraclinical-command";
import { prepaySituation } from "./prisma-payment-repository";

export type ServiceRecord = { id: string; code: string; name: string; price: number; description: string | null; defaultConclusion: string | null; printConfig: unknown; active: boolean };
export type OrderStatus = "ORDERED" | "IN_PROGRESS" | "RESULTED" | "CANCELLED";
export type OrderRecord = {
  id: string; visitId: string; serviceId: string; serviceCode: string; serviceName: string; price: number; status: OrderStatus; prepayRequired: boolean; clinicalNote: string | null;
  orderedAt: Date; orderedByName: string | null; startedAt: Date | null; serviceDescription: string | null; serviceDefaultConclusion: string | null; resultDescription: string | null; resultText: string | null; resultedAt: Date | null; resultedByName: string | null; cancelReason: string | null; cancelledAt: Date | null;
};

const serviceSelect = { id: true, code: true, name: true, price: true, description: true, defaultConclusion: true, printConfig: true, active: true } as const;

type OrderRow = Prisma.ParaclinicalOrderGetPayload<Record<string, never>>;

async function toOrders(prisma: PrismaClient | Prisma.TransactionClient, rows: OrderRow[]): Promise<OrderRecord[]> {
  const ids = [...new Set(rows.flatMap((row) => [row.orderedBy, row.resultedBy].filter((id): id is string => Boolean(id))))];
  const names = new Map((ids.length ? await prisma.doctorAccount.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }) : []).map((account) => [account.id, account.displayName]));
  const services = new Map((await prisma.paraclinicalService.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.serviceId))] } }, select: { id: true, description: true, defaultConclusion: true } })).map((service) => [service.id, service]));
  return rows.map((row) => ({
    id: row.id, visitId: row.visitId, serviceId: row.serviceId, serviceCode: row.serviceCode, serviceName: row.serviceName, price: row.price, status: row.status, prepayRequired: row.prepayRequired, clinicalNote: row.clinicalNote,
    orderedAt: row.orderedAt, orderedByName: names.get(row.orderedBy) ?? null, startedAt: row.startedAt, serviceDescription: services.get(row.serviceId)?.description ?? null, serviceDefaultConclusion: services.get(row.serviceId)?.defaultConclusion ?? null, resultDescription: row.resultDescription, resultText: row.resultText, resultedAt: row.resultedAt,
    resultedByName: row.resultedBy ? names.get(row.resultedBy) ?? null : null, cancelReason: row.cancelReason, cancelledAt: row.cancelledAt,
  }));
}

/** Khóa dòng lượt khám để chỉ định, kết quả, hủy tuần tự với hoàn thành, mở lại, hủy phiếu và thu tiền (các thao tác đó cũng khóa dòng này). */
async function lockVisit(transaction: Prisma.TransactionClient, visitId: string): Promise<{ status: string; visitCode: string | null }> {
  const rows = await transaction.$queryRaw<Array<{ status: string; visit_code: string | null }>>(Prisma.sql`SELECT status::text AS status, visit_code FROM clinical_visits WHERE id = ${visitId}::uuid FOR UPDATE`);
  if (!rows[0]) throw new ParaclinicalDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  // Chạm dòng lượt khám (không chỉ khóa): hoàn thành phiếu chạy Serializable và chụp dữ liệu từ lúc chờ khóa, nên nếu chỉ khóa thì nó
  // không thấy chỉ định vừa thêm và vẫn chốt phiếu còn chỉ định mở. Dòng bị sửa thì Postgres báo xung đột tuần tự, hoàn thành chạy lại và thấy chỉ định.
  await transaction.$executeRaw(Prisma.sql`UPDATE clinical_visits SET updated_at = now() WHERE id = ${visitId}::uuid`);
  return { status: rows[0].status, visitCode: rows[0].visit_code };
}
/** Chỉ định tạo lúc cấu hình thu trước chỉ thực hiện được khi đã thu đủ tiền cận lâm sàng của phiếu. */
async function requirePrepaid(transaction: Prisma.TransactionClient, order: { visitId: string; prepayRequired: boolean }): Promise<void> {
  if (!order.prepayRequired) return;
  const situation = await prepaySituation(transaction, order.visitId);
  if (situation.outstanding > 0) throw new ParaclinicalDomainError("CONFLICT", `Chưa thu tiền cận lâm sàng (còn ${situation.outstanding.toLocaleString("vi-VN")} đ). Thu tiền trước khi thực hiện.`);
}
const requireDraft = (visit: { status: string }) => { if (visit.status !== "DRAFT") throw new ParaclinicalDomainError("CONFLICT", "Chỉ lượt khám nháp mới thêm, sửa hoặc hủy được chỉ định cận lâm sàng."); };

export class PrismaParaclinicalRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listServices(includeInactive: boolean): Promise<ServiceRecord[]> {
    return this.prisma.paraclinicalService.findMany({ where: includeInactive ? {} : { active: true }, orderBy: [{ name: "asc" }, { code: "asc" }], select: serviceSelect });
  }

  async createService(input: { code: string; name: string; price: number; description?: string; defaultConclusion?: string; printConfig?: unknown }, actorId: string): Promise<ServiceRecord> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.paraclinicalService.create({ data: { code: input.code, name: input.name, price: input.price, description: input.description || null, defaultConclusion: input.defaultConclusion || null, printConfig: (input.printConfig ?? undefined) as Prisma.InputJsonValue | undefined }, select: serviceSelect });
        await transaction.auditEvent.create({ data: { actorId, action: "PARACLINICAL_SERVICE_CREATED", objectType: "ParaclinicalService", objectId: created.id, metadata: { code: created.code, name: created.name, price: created.price } } });
        return created;
      });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2002")) throw new ParaclinicalDomainError("CONFLICT", "Mã dịch vụ đã tồn tại.");
      throw error;
    }
  }

  async updateService(id: string, patch: { name?: string; price?: number; description?: string; defaultConclusion?: string; printConfig?: unknown; active?: boolean }, actorId: string): Promise<ServiceRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const before = await transaction.paraclinicalService.findUnique({ where: { id }, select: serviceSelect });
      if (!before) throw new ParaclinicalDomainError("NOT_FOUND", "Không tìm thấy dịch vụ.");
      const updated = await transaction.paraclinicalService.update({ where: { id }, data: { name: patch.name, price: patch.price, active: patch.active, ...(patch.description !== undefined ? { description: patch.description || null } : {}), ...(patch.defaultConclusion !== undefined ? { defaultConclusion: patch.defaultConclusion || null } : {}), ...(patch.printConfig !== undefined ? { printConfig: patch.printConfig === null ? Prisma.DbNull : (patch.printConfig as Prisma.InputJsonValue) } : {}) }, select: serviceSelect });
      await transaction.auditEvent.create({ data: { actorId, action: "PARACLINICAL_SERVICE_UPDATED", objectType: "ParaclinicalService", objectId: id, metadata: { code: before.code, from: { name: before.name, price: before.price, active: before.active }, to: { name: updated.name, price: updated.price, active: updated.active } } } });
      return updated;
    });
  }

  async listOrders(visitId: string): Promise<OrderRecord[]> {
    return toOrders(this.prisma, await this.prisma.paraclinicalOrder.findMany({ where: { visitId }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }] }));
  }

  /** Chỉ định một dịch vụ (tên và giá chụp lại). Gọi lại cùng khóa trả đúng chỉ định cũ. Chỉ phiếu nháp. */
  async createOrder(visitId: string, serviceId: string, actorId: string, idempotencyKey: string, options: { prepayActive: boolean; clinicalNote?: string } = { prepayActive: false }): Promise<{ order: OrderRecord; replayed: boolean }> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const visit = await lockVisit(transaction, visitId);
        const existing = await transaction.paraclinicalOrder.findUnique({ where: { idempotencyKey } });
        if (existing) {
          if (existing.visitId !== visitId || existing.serviceId !== serviceId) throw new ParaclinicalDomainError("CONFLICT", "Khóa idempotency đã được dùng cho thao tác khác.");
          return { order: (await toOrders(transaction, [existing]))[0], replayed: true };
        }
        requireDraft(visit);
        const service = await transaction.paraclinicalService.findUnique({ where: { id: serviceId }, select: serviceSelect });
        if (!service) throw new ParaclinicalDomainError("NOT_FOUND", "Không tìm thấy dịch vụ.");
        if (!service.active) throw new ParaclinicalDomainError("CONFLICT", "Dịch vụ này đã ngừng sử dụng.");
        const created = await transaction.paraclinicalOrder.create({ data: { visitId, serviceId, serviceCode: service.code, serviceName: service.name, price: service.price, orderedBy: actorId, idempotencyKey, prepayRequired: options.prepayActive, clinicalNote: options.clinicalNote?.trim() || null } });
        await transaction.auditEvent.create({ data: { actorId, action: "PARACLINICAL_ORDERED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visitCode, orderId: created.id, serviceCode: service.code, price: service.price, prepayRequired: options.prepayActive } } });
        return { order: (await toOrders(transaction, [created]))[0], replayed: false };
      });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2002")) throw new ParaclinicalDomainError("CONFLICT", "Yêu cầu đang được xử lý hoặc đã trùng, hãy tải lại.");
      throw error;
    }
  }

  private async lockOrder(transaction: Prisma.TransactionClient, visitId: string, orderId: string) {
    const visit = await lockVisit(transaction, visitId);
    const order = await transaction.paraclinicalOrder.findFirst({ where: { id: orderId, visitId } });
    if (!order) throw new ParaclinicalDomainError("NOT_FOUND", "Không tìm thấy chỉ định.");
    return { visit, order };
  }

  /** Bắt đầu thực hiện. Đã bắt đầu rồi thì trả nguyên (idempotent). */
  async start(visitId: string, orderId: string, actorId: string): Promise<OrderRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const { visit, order } = await this.lockOrder(transaction, visitId, orderId);
      if (order.status === "IN_PROGRESS") return (await toOrders(transaction, [order]))[0];
      requireDraft(visit);
      if (order.status !== "ORDERED") throw new ParaclinicalDomainError("CONFLICT", "Chỉ định này không còn ở trạng thái chờ thực hiện.");
      await requirePrepaid(transaction, order);
      const updated = await transaction.paraclinicalOrder.update({ where: { id: orderId }, data: { status: "IN_PROGRESS", startedBy: actorId, startedAt: new Date() } });
      await transaction.auditEvent.create({ data: { actorId, action: "PARACLINICAL_STARTED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visitCode, orderId, serviceCode: order.serviceCode } } });
      return (await toOrders(transaction, [updated]))[0];
    });
  }

  /** Ghi kết quả (cũng dùng để sửa kết quả khi phiếu còn nháp). Chưa bấm bắt đầu thì tự ghi mốc bắt đầu. */
  async saveResult(visitId: string, orderId: string, actorId: string, result: { resultText: string; resultDescription: string }): Promise<OrderRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const { visit, order } = await this.lockOrder(transaction, visitId, orderId);
      requireDraft(visit);
      if (order.status === "CANCELLED") throw new ParaclinicalDomainError("CONFLICT", "Chỉ định đã hủy, không ghi kết quả được.");
      if (order.status !== "RESULTED") await requirePrepaid(transaction, order); // sửa kết quả đã ghi thì không cần kiểm lại
      const now = new Date();
      const updated = await transaction.paraclinicalOrder.update({
        where: { id: orderId },
        data: { status: "RESULTED", resultText: result.resultText, resultDescription: result.resultDescription || null, resultedBy: actorId, resultedAt: now, ...(order.startedAt ? {} : { startedBy: actorId, startedAt: now }) },
      });
      await transaction.auditEvent.create({ data: { actorId, action: order.status === "RESULTED" ? "PARACLINICAL_RESULT_UPDATED" : "PARACLINICAL_RESULTED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visitCode, orderId, serviceCode: order.serviceCode } } });
      return (await toOrders(transaction, [updated]))[0];
    });
  }

  /** Hủy chỉ định chưa có kết quả, kèm lý do. Hủy rồi thì trả nguyên. */
  async cancel(visitId: string, orderId: string, actorId: string, reason: string): Promise<OrderRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const { visit, order } = await this.lockOrder(transaction, visitId, orderId);
      if (order.status === "CANCELLED") return (await toOrders(transaction, [order]))[0];
      requireDraft(visit);
      if (order.status === "RESULTED") throw new ParaclinicalDomainError("CONFLICT", "Chỉ định đã có kết quả, không hủy được.");
      // Đã thu trước tiền cận lâm sàng mà hủy làm số phải thu thấp hơn số đã thu thì phải hủy khoản thu trước (không để tiền treo).
      if (order.prepayRequired) {
        const situation = await prepaySituation(transaction, visitId);
        if (situation.paid > situation.required - order.price) throw new ParaclinicalDomainError("CONFLICT", "Đã thu tiền cận lâm sàng. Hãy hủy khoản thu trước khi hủy chỉ định.");
      }
      const updated = await transaction.paraclinicalOrder.update({ where: { id: orderId }, data: { status: "CANCELLED", cancelReason: reason, cancelledBy: actorId, cancelledAt: new Date() } });
      await transaction.auditEvent.create({ data: { actorId, action: "PARACLINICAL_CANCELLED", objectType: "Visit", objectId: visitId, metadata: { visitCode: visit.visitCode, orderId, serviceCode: order.serviceCode, reason } } });
      return (await toOrders(transaction, [updated]))[0];
    });
  }
}
