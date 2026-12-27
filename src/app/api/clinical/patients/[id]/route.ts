import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPatient, updatePatient } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PatientDomainError } from "@/server/clinical/domain/patient-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof PatientDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_patient_detail_api_unhandled_error", error, "Không thể xử lý hồ sơ bệnh nhân.");
}

type RouteContext = { params: Promise<{ id: string }> };

async function getHandler(_request: Request, context: RouteContext): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return Response.json({ item: await getPatient((await context.params).id, new PrismaPatientRepository(getPrismaClient())) }); } catch (error) { return errorResponse(error); }
}

async function patchHandler(request: Request, context: RouteContext): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const confirmDuplicate = typeof input === "object" && input !== null && (input as Record<string, unknown>).confirmDuplicate === true;
    const item = await updatePatient((await context.params).id, input, doctor.id, new PrismaPatientRepository(getPrismaClient()), { confirmDuplicate });
    schedulePatientAppSync();
    return Response.json({ item });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("patient.view", getHandler);
export const PATCH = guardRoute("patient.manage", patchHandler);
