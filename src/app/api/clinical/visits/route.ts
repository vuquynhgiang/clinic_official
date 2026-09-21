import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { createVisit, listVisits } from "@/server/clinical/application/visit-service";
import { clinicTodayIso, VisitDomainError } from "@/server/clinical/domain/visit-command";

export const runtime = "nodejs";

function serializeVisit(item: Awaited<ReturnType<typeof listVisits>>["items"][number]) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

function errorResponse(error: unknown): Response {
  if (error instanceof VisitDomainError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400;
    return Response.json({ error: { code: error.code, message: error.message } }, { status });
  }
  console.error("clinical_visit_api_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý lượt khám." } }, { status: 500 });
}

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await listVisits(params, new PrismaVisitRepository(getPrismaClient()));
    return Response.json({ ...result, items: result.items.map(serializeVisit) });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await createVisit(input, doctor.id, new PrismaVisitRepository(getPrismaClient()), { idempotencyKey: request.headers.get("idempotency-key") ?? undefined, today: clinicTodayIso() });
    return Response.json({ item: serializeVisit(result) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}
