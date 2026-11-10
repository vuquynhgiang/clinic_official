import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { previewPrescription } from "@/server/inventory/application/fefo-preview-service";
import { PrismaFefoPreviewRepository } from "@/server/inventory/adapters/prisma-fefo-preview-repository";
import { FefoPreviewDomainError } from "@/server/inventory/domain/fefo-preview-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function serializeResult(result: Awaited<ReturnType<typeof previewPrescription>>) {
  return result;
}

function errorResponse(error: unknown): Response {
  if (error instanceof FefoPreviewDomainError) return domainErrorResponse(error);
  return internalErrorResponse("clinical_prescription_preview_unhandled_error", error, "Không thể kiểm tra tồn thuốc.");
}

async function postHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await previewPrescription((await context.params).id, new PrismaFefoPreviewRepository(getPrismaClient()));
    return Response.json({ preview: serializeResult(result) });
  } catch (error) { return errorResponse(error); }
}

export const POST = guardRoute("visit.write", postHandler);
