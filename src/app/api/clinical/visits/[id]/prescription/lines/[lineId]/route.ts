import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { deletePrescriptionLine, updatePrescriptionLine } from "@/server/clinical/application/prescription-service";
import { PrescriptionDomainError } from "@/server/clinical/domain/prescription-command";

export const runtime = "nodejs";

function serializePrescription(item: Awaited<ReturnType<typeof updatePrescriptionLine>>) {
  return { ...item, lines: item.lines.map((line) => ({ ...line, createdAt: line.createdAt.toISOString() })) };
}

function errorResponse(error: unknown): Response {
  if (error instanceof PrescriptionDomainError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400;
    return Response.json({ error: { code: error.code, message: error.message } }, { status });
  }
  console.error("clinical_prescription_line_api_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý dòng toa thuốc." } }, { status: 500 });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string; lineId: string }> }): Promise<Response> {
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

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; lineId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = await context.params;
    const item = await deletePrescriptionLine(params.id, params.lineId, doctor.id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) });
  } catch (error) { return errorResponse(error); }
}
