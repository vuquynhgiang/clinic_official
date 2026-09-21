import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { createPrescriptionLine, getPrescription } from "@/server/clinical/application/prescription-service";
import { PrescriptionDomainError } from "@/server/clinical/domain/prescription-command";

export const runtime = "nodejs";

function serializePrescription(item: Awaited<ReturnType<typeof getPrescription>>) {
  return { ...item, lines: item.lines.map((line) => ({ ...line, createdAt: line.createdAt.toISOString() })) };
}

function errorResponse(error: unknown): Response {
  if (error instanceof PrescriptionDomainError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400;
    return Response.json({ error: { code: error.code, message: error.message } }, { status });
  }
  console.error("clinical_prescription_api_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý toa thuốc." } }, { status: 500 });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const item = await getPrescription((await context.params).id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const item = await createPrescriptionLine((await context.params).id, input, doctor.id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}
