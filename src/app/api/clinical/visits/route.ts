import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createVisit, listVisits } from "@/server/clinical/application/visit-service";
import { clinicTodayIso, VisitDomainError } from "@/server/clinical/domain/visit-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
import { redactVisit, visitAccessFor } from "@/server/authz/visit-access";

export const runtime = "nodejs";

function serializeVisit(item: Awaited<ReturnType<typeof listVisits>>["items"][number]) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), revisitDate: item.revisitDate?.toISOString().slice(0, 10) ?? null, patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

function errorResponse(error: unknown): Response {
  if (error instanceof VisitDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_visit_api_unhandled_error", error, "Không thể xử lý lượt khám.");
}

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await listVisits(params, new PrismaVisitRepository(getPrismaClient()));
    const access = await visitAccessFor(doctor, "GET /api/clinical/visits");
    return Response.json({ ...result, items: result.items.map((item) => redactVisit(serializeVisit(item), access)) });
  } catch (error) { return errorResponse(error); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await createVisit(input, doctor.id, new PrismaVisitRepository(getPrismaClient()), { idempotencyKey: request.headers.get("idempotency-key") ?? undefined, today: clinicTodayIso() });
    return Response.json({ item: redactVisit(serializeVisit(result), await visitAccessFor(doctor, "POST /api/clinical/visits")) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("visit.view", getHandler);
export const POST = guardRoute("visit.write", postHandler);
