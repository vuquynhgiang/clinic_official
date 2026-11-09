import { appointmentRequestHash, AppointmentDomainError, parseAppointmentCancel, parseAppointmentFilter, parseAppointmentId, parseAppointmentInput, parseAppointmentUpdate, type AppointmentFilter, type AppointmentInput, type AppointmentStatus, type AppointmentUpdate } from "../domain/appointment-command";

export type AppointmentRecord = {
  id: string;
  appointmentCode: string;
  patientId: string;
  patient: { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
  scheduledAt: Date;
  durationMinutes: number;
  reason: string;
  status: AppointmentStatus;
  cancelReason: string | null;
  cancelledAt: Date | null;
};
/** Cảnh báo (không chặn): cùng bệnh nhân còn lịch BOOKED khác chồng khung giờ; bác sĩ/lễ tân tự quyết. */
export type AppointmentResult = { item: AppointmentRecord; overlaps: { id: string; appointmentCode: string; scheduledAt: Date }[] };

export interface AppointmentRepository {
  list(filter: AppointmentFilter): Promise<AppointmentRecord[]>;
  findById(id: string): Promise<AppointmentRecord | null>;
  create(input: AppointmentInput, actorId: string, idempotencyKey: string, requestHash: string): Promise<AppointmentResult>;
  update(id: string, input: AppointmentUpdate, actorId: string): Promise<AppointmentResult>;
  cancel(id: string, reason: string, actorId: string): Promise<AppointmentRecord>;
}

export async function listAppointments(input: unknown, repository: AppointmentRepository) {
  return repository.list(parseAppointmentFilter(input));
}

export async function getAppointment(id: string, repository: AppointmentRepository) {
  const item = await repository.findById(parseAppointmentId(id));
  if (!item) throw new AppointmentDomainError("NOT_FOUND", "Không tìm thấy lịch hẹn.");
  return item;
}

export async function createAppointment(input: unknown, actorId: string, repository: AppointmentRepository, options: { idempotencyKey?: string | null; now?: Date }) {
  const idempotencyKey = options.idempotencyKey?.trim();
  if (!idempotencyKey) throw new AppointmentDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency cho thao tác tạo lịch hẹn.");
  if (idempotencyKey.length > 100) throw new AppointmentDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  const parsed = parseAppointmentInput(input, options.now);
  return repository.create(parsed, actorId, idempotencyKey, appointmentRequestHash(parsed));
}

export async function updateAppointment(id: string, input: unknown, actorId: string, repository: AppointmentRepository, options?: { now?: Date }) {
  return repository.update(parseAppointmentId(id), parseAppointmentUpdate(input, options?.now), actorId);
}

export async function cancelAppointment(id: string, input: unknown, actorId: string, repository: AppointmentRepository) {
  return repository.cancel(parseAppointmentId(id), parseAppointmentCancel(input).reason, actorId);
}
