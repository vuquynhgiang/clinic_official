import { parseQueueFilter, parseQueueId, parseReorderInput, parseWalkInInput, walkInRequestHash, QueueDomainError, type QueueDisplayStatus, type QueueFlags, type QueueReorderStatus, type WalkInInput } from "../domain/queue-command";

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
  /** Lúc lấy số. */
  createdAt: Date;
  /** Giờ hoàn thành phiếu, chỉ có khi hiển thị là DONE (phiếu đã hoàn thành bị khóa sửa nên `updatedAt` của phiếu là mốc hoàn thành). */
  completedAt: Date | null;
  /** Tiền khám + tiền toa (không tính dòng mua ngoài); chỉ để hiển thị ở quầy thu ngân, tính ra từ phiếu. */
  /** Thứ tự kéo thả còn hiệu lực ở chặng hiện tại (null: chưa xếp, theo số thứ tự). */
  position: number | null;
  /** Chỉ định cận lâm sàng chưa có kết quả, đã có kết quả, và mốc chỉ định sớm nhất còn mở (null khi không còn chỉ định mở). */
  openOrders: number;
  /** Số khoản thu thường (không tính thu trước) và tiền cận lâm sàng còn phải thu trước khi thực hiện. */
  regularPaymentCount: number;
  prepayOutstanding: number;
  resultedOrders: number;
  paraclinicalSince: Date | null;
  amountDue: number;
  /** Tổng các khoản thu đang hiệu lực, số khoản đó, và phần còn nợ (= phải thu trừ đã thu); đều tính ra từ phiếu và khoản thu. */
  paid: number;
  paymentCount: number;
  outstanding: number;
};

export interface QueueRepository {
  list(queueDate: Date, flags?: QueueFlags): Promise<QueueTicketRecord[]>;
  /** Bệnh nhân đến theo lịch hẹn: lịch → ARRIVED, cấp số, sinh Visit DRAFT trong một transaction. Gọi lại với lịch đã ARRIVED trả đúng ticket cũ. */
  arrive(appointmentId: string, actorId: string, now: Date): Promise<{ ticket: QueueTicketRecord; replayed: boolean }>;
  walkIn(input: WalkInInput, actorId: string, idempotencyKey: string, requestHash: string, now: Date): Promise<{ ticket: QueueTicketRecord; replayed: boolean }>;
  /** Lưu thứ tự kéo thả của một cột: `ids` theo thứ tự mới, mọi ticket phải đang ở đúng chặng `status`. */
  reorder(status: QueueReorderStatus, ids: string[], flags: QueueFlags): Promise<void>;
  call(id: string, actorId: string): Promise<QueueTicketRecord>;
  /** Hoàn gọi số: IN_PROGRESS → WAITING khi phiếu còn nháp và chưa có chỉ định cận lâm sàng nào. */
  uncall(id: string, actorId: string): Promise<QueueTicketRecord>;
  cancel(id: string, actorId: string): Promise<QueueTicketRecord>;
  markNoShow(appointmentId: string, actorId: string): Promise<void>;
}

export async function listQueue(input: unknown, today: Date, repository: QueueRepository, options: QueueFlags = {}) {
  const filter = parseQueueFilter(input);
  return repository.list(filter.date ? new Date(`${filter.date}T00:00:00.000Z`) : today, options);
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
export const uncallTicket = (id: string, actorId: string, repository: QueueRepository) => repository.uncall(parseQueueId(id), actorId);
export const cancelTicket = (id: string, actorId: string, repository: QueueRepository) => repository.cancel(parseQueueId(id), actorId);
export const markAppointmentNoShow = (id: string, actorId: string, repository: QueueRepository) => repository.markNoShow(parseQueueId(id), actorId);

export async function reorderQueue(input: unknown, repository: QueueRepository, options: QueueFlags = {}) {
  const parsed = parseReorderInput(input);
  await repository.reorder(parsed.status, parsed.ids, options);
}
