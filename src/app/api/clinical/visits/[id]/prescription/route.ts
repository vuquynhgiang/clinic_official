import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { assertNationalRxPrescribable, NationalRxBlockedError } from "@/server/integrations/national-rx/prescribable";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { createPrescriptionLine, getPrescription } from "@/server/clinical/application/prescription-service";
import { PrescriptionDomainError } from "@/server/clinical/domain/prescription-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function serializePrescription(item: Awaited<ReturnType<typeof getPrescription>>) {
  return { ...item, lines: item.lines.map((line) => ({ ...line, createdAt: line.createdAt.toISOString() })) };
}

function errorResponse(error: unknown): Response {
  if (error instanceof PrescriptionDomainError || error instanceof NationalRxBlockedError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_prescription_api_unhandled_error", error, "Không thể xử lý toa thuốc.");
}

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const item = await getPrescription((await context.params).id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) });
  } catch (error) { return errorResponse(error); }
}

async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const visitId = (await context.params).id;
    await assertNationalRxPrescribable(getPrismaClient(), visitId);
    const item = await createPrescriptionLine(visitId, input, doctor.id, new PrismaPrescriptionRepository(getPrismaClient()));
    return Response.json({ item: serializePrescription(item) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("prescription.view", getHandler);
export const POST = guardRoute("visit.write", postHandler);
