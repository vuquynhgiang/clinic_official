import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaAppointmentRepository } from "@/server/clinical/adapters/prisma-appointment-repository";
import { cancelAppointment } from "@/server/clinical/application/appointment-service";
import { AppointmentDomainError } from "@/server/clinical/domain/appointment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { serializeAppointment } from "../../serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Hủy lịch hẹn đang BOOKED; body { reason } bắt buộc. Hủy lại lịch đã hủy trả 409. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    return Response.json({ item: serializeAppointment(await cancelAppointment(id, body, doctor.id, new PrismaAppointmentRepository(getPrismaClient()))) });
  } catch (error) {
    if (error instanceof AppointmentDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_appointment_cancel_unhandled_error", error, "Không thể hủy lịch hẹn.");
  }
}

export const POST = guardRoute("appointment.manage", postHandler);
