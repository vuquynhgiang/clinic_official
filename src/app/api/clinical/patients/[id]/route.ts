import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPatient, updatePatient } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PatientDomainError } from "@/server/clinical/domain/patient-command";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof PatientDomainError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400;
    return Response.json({ error: { code: error.code, message: error.message, ...(error.candidates ? { candidates: error.candidates } : {}) } }, { status });
  }
  console.error("clinical_patient_detail_api_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý hồ sơ bệnh nhân." } }, { status: 500 });
}

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return Response.json({ item: await getPatient((await context.params).id, new PrismaPatientRepository(getPrismaClient())) }); } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try { return Response.json({ item: await updatePatient((await context.params).id, input, doctor.id, new PrismaPatientRepository(getPrismaClient())) }); } catch (error) { return errorResponse(error); }
}
