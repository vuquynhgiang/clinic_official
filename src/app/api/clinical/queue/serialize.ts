import type { QueueTicketRecord } from "@/server/clinical/application/queue-service";

export function serializeTicket(ticket: QueueTicketRecord) {
  return { ...ticket, queueDate: ticket.queueDate.toISOString().slice(0, 10), calledAt: ticket.calledAt?.toISOString() ?? null, createdAt: ticket.createdAt.toISOString(), completedAt: ticket.completedAt?.toISOString() ?? null, payment: ticket.payment ? { ...ticket.payment, paidAt: ticket.payment.paidAt.toISOString() } : null };
}
