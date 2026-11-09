import { parseQueueFilter, parseQueueId, parseWalkInInput, walkInRequestHash, QueueDomainError, type QueueDisplayStatus, type WalkInInput } from "../domain/queue-command";

export type QueueTicketRecord = {
  id: string;
  queueDate: Date;
  number: number;
  patient: { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
  appointmentCode: string | null;
  visitId: string;
  visitCode: string | null;
  status: QueueDisplayStatus;
  calledAt: Date | null;
};

export interface QueueRepository {
  list(queueDate: Date): Promise<QueueTicketRecord[]>;
  /** Bệnh nhân đến theo lịch hẹn: lịch → ARRIVED, cấp số, sinh Visit DRAFT trong một transaction. Gọi lại với lịch đã ARRIVED trả đúng ticket cũ. */
  arrive(appointmentId: string, actorId: string, now: Date): Promise<{ ticket: QueueTicketRecord; replayed: boolean }>;
  walkIn(input: WalkInInput, actorId: string, idempotencyKey: string, requestHash: string, now: Date): Promise<{ ticket: QueueTicketRecord; replayed: boolean }>;
  call(id: string, actorId: string): Promise<QueueTicketRecord>;
  cancel(id: string, actorId: string): Promise<QueueTicketRecord>;
  markNoShow(appointmentId: string, actorId: string): Promise<void>;
}

export async function listQueue(input: unknown, today: Date, repository: QueueRepository) {
  const filter = parseQueueFilter(input);
  return repository.list(filter.date ? new Date(`${filter.date}T00:00:00.000Z`) : today);
}

export const arriveAppointment = (appointmentId: string, actorId: string, repository: QueueRepository, now = new Date()) =>
  repository.arrive(parseQueueId(appointmentId), actorId, now);

export async function addWalkIn(input: unknown, actorId: string, repository: QueueRepository, options: { idempotencyKey?: string | null; now?: Date }) {
  const idempotencyKey = options.idempotencyKey?.trim();
  if (!idempotencyKey) throw new QueueDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency cho thao tác lấy số.");
  if (idempotencyKey.length > 100) throw new QueueDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  const parsed = parseWalkInInput(input);
  return repository.walkIn(parsed, actorId, idempotencyKey, walkInRequestHash(parsed), options.now ?? new Date());
}

export const callTicket = (id: string, actorId: string, repository: QueueRepository) => repository.call(parseQueueId(id), actorId);
export const cancelTicket = (id: string, actorId: string, repository: QueueRepository) => repository.cancel(parseQueueId(id), actorId);
export const markAppointmentNoShow = (id: string, actorId: string, repository: QueueRepository) => repository.markNoShow(parseQueueId(id), actorId);
