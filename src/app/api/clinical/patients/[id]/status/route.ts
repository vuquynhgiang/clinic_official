import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { setPatientStatus } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PatientDomainError } from "@/server/clinical/domain/patient-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** D65: ngừng (`{ active: false, reason }`) hoặc dùng lại (`{ active: true }`) hồ sơ bệnh nhân. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const item = await setPatientStatus((await context.params).id, await request.json().catch(() => null), doctor.id, new PrismaPatientRepository(getPrismaClient()));
    schedulePatientAppSync();
    return Response.json({ item });
  } catch (error) {
    if (error instanceof PatientDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_patient_status_unhandled_error", error, "Không thể đổi trạng thái hồ sơ bệnh nhân.");
  }
}

export const POST = guardRoute("patient.manage", postHandler);
