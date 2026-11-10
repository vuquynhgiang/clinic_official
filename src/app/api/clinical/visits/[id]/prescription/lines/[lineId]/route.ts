import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { deletePrescriptionLine, updatePrescriptionLine } from "@/server/clinical/application/prescription-service";
import { PrescriptionDomainError } from "@/server/clinical/domain/prescription-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function serializePrescription(item: Awaited<ReturnType<typeof updatePrescriptionLine>>) {
  return { ...item, lines: item.lines.map((line) => ({ ...line, createdAt: line.createdAt.toISOString() })) };
}

function errorResponse(error: unknown): Response {
  if (error instanceof PrescriptionDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_prescription_line_api_unhandled_error", error, "Không thể xử lý dòng toa thuốc.");
}

async function putHandler(request: Request, context: { params: Promise<{ id: string; lineId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const params = await context.params;
    const item = await updatePrescriptionLine(params.id, params.lineId, input, doctor.id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) });
  } catch (error) { return errorResponse(error); }
}

async function deleteHandler(_request: Request, context: { params: Promise<{ id: string; lineId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = await context.params;
    const item = await deletePrescriptionLine(params.id, params.lineId, doctor.id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) });
  } catch (error) { return errorResponse(error); }
}

export const PUT = guardRoute("visit.write", putHandler);
export const DELETE = guardRoute("visit.write", deleteHandler);
