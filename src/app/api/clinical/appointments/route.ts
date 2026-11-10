import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaAppointmentRepository } from "@/server/clinical/adapters/prisma-appointment-repository";
import { createAppointment, listAppointments } from "@/server/clinical/application/appointment-service";
import { AppointmentDomainError } from "@/server/clinical/domain/appointment-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { serializeAppointment, serializeAppointmentResult } from "./serialize";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof AppointmentDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_appointment_api_unhandled_error", error, "Không thể xử lý lịch hẹn.");
}

/** Danh sách lịch hẹn trong khoảng `from`–`to` (ISO 8601 có múi giờ, tối đa 100 ngày), cho giao diện lịch. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const items = await listAppointments(params, new PrismaAppointmentRepository(getPrismaClient()));
    return Response.json({ items: items.map(serializeAppointment) });
  } catch (error) { return errorResponse(error); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await createAppointment(input, doctor.id, new PrismaAppointmentRepository(getPrismaClient()), { idempotencyKey: request.headers.get("idempotency-key") });
    return Response.json(serializeAppointmentResult(result), { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("appointment.view", getHandler);
export const POST = guardRoute("appointment.manage", postHandler);
