import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { getVisit, updateVisit } from "@/server/clinical/application/visit-service";
import { VisitDomainError } from "@/server/clinical/domain/visit-command";

export const runtime = "nodejs";

function serializeVisit(item: Awaited<ReturnType<typeof getVisit>>) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const item = await getVisit((await context.params).id, new PrismaVisitRepository(getPrismaClient()));
    return Response.json({ item: serializeVisit(item) });
  } catch (error) {
    if (error instanceof VisitDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 });
    console.error("clinical_visit_detail_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tải lượt khám." } }, { status: 500 });
  }
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const item = await updateVisit((await context.params).id, input, doctor.id, new PrismaVisitRepository(getPrismaClient()));
    return Response.json({ item: serializeVisit(item) });
  } catch (error) {
    if (error instanceof VisitDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 });
    console.error("clinical_visit_update_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể cập nhật lượt khám." } }, { status: 500 });
  }
}
