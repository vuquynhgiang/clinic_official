import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { previewPrescription } from "@/server/inventory/application/fefo-preview-service";
import { PrismaFefoPreviewRepository } from "@/server/inventory/adapters/prisma-fefo-preview-repository";
import { FefoPreviewDomainError } from "@/server/inventory/domain/fefo-preview-command";

export const runtime = "nodejs";

function serializeResult(result: Awaited<ReturnType<typeof previewPrescription>>) {
  return result;
}

function errorResponse(error: unknown): Response {
  if (error instanceof FefoPreviewDomainError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400;
    return Response.json({ error: { code: error.code, message: error.message } }, { status });
  }
  console.error("clinical_prescription_preview_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể kiểm tra tồn thuốc." } }, { status: 500 });
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await previewPrescription((await context.params).id, new PrismaFefoPreviewRepository(getPrismaClient()));
    return Response.json({ preview: serializeResult(result) });
  } catch (error) { return errorResponse(error); }
}
