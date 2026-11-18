import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createPatient, listPatients } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PatientDomainError } from "@/server/clinical/domain/patient-command";
import { domainErrorResponse, internalErrorResponse, isPrismaErrorCode } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof PatientDomainError) return domainErrorResponse(error);
  if (isPrismaErrorCode(error, "P2002")) return Response.json({ error: { code: "CONFLICT", message: "Mã hồ sơ hoặc khóa tạo hồ sơ đã tồn tại. Vui lòng thử lại." } }, { status: 409 });
  return internalErrorResponse("clinical_patient_api_unhandled_error", error, "Không thể xử lý hồ sơ bệnh nhân.");
}

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    return Response.json(await listPatients(params, new PrismaPatientRepository(getPrismaClient())));
  } catch (error) { return errorResponse(error); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Dữ liệu hồ sơ bệnh nhân không hợp lệ." } }, { status: 400 });
    const body = input as Record<string, unknown>;
    const result = await createPatient(body, doctor.id, new PrismaPatientRepository(getPrismaClient()), { confirmDuplicate: body.confirmDuplicate === true, idempotencyKey: request.headers.get("idempotency-key") ?? (typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined) });
    schedulePatientAppSync();
    return Response.json({ item: result }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("patient.view", getHandler);
export const POST = guardRoute("patient.manage", postHandler);
