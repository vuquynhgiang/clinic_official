import type { AppointmentRecord, AppointmentResult } from "@/server/clinical/application/appointment-service";

/** Thời điểm trả ISO 8601 (UTC, có "Z"); client hiển thị theo giờ phòng khám. */
export function serializeAppointment(item: AppointmentRecord) {
  return { ...item, scheduledAt: item.scheduledAt.toISOString(), cancelledAt: item.cancelledAt?.toISOString() ?? null };
}

export function serializeAppointmentResult(result: AppointmentResult) {
  return { item: serializeAppointment(result.item), overlaps: result.overlaps.map((other) => ({ ...other, scheduledAt: other.scheduledAt.toISOString() })) };
}
