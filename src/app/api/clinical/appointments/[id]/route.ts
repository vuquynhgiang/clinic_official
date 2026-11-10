import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaAppointmentRepository } from "@/server/clinical/adapters/prisma-appointment-repository";
import { getAppointment, updateAppointment } from "@/server/clinical/application/appointment-service";
import { AppointmentDomainError } from "@/server/clinical/domain/appointment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { serializeAppointment, serializeAppointmentResult } from "../serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof AppointmentDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_appointment_api_unhandled_error", error, "Không thể xử lý lịch hẹn.");
}

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    return Response.json({ item: serializeAppointment(await getAppointment(id, new PrismaAppointmentRepository(getPrismaClient()))) });
  } catch (error) { return errorResponse(error); }
}

/** Sửa lịch hẹn đang BOOKED (đổi giờ, thời lượng, lý do). Thiếu field = giữ nguyên. */
async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const { id } = await context.params;
    return Response.json(serializeAppointmentResult(await updateAppointment(id, input, doctor.id, new PrismaAppointmentRepository(getPrismaClient()))));
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("appointment.view", getHandler);
export const PATCH = guardRoute("appointment.manage", patchHandler);
