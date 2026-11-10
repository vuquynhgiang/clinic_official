import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { getPendingDocumentDetail } from "@/server/assistant/application/pending-documents";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Chi tiết một phiếu kho đang chờ để người dùng xem trước khi duyệt. Chỉ đọc. */
async function getHandler(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { kind, id } = await params;
    return Response.json({ document: await getPendingDocumentDetail({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, kind, id) });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_pending_document_get_unhandled_error", error, "Không thể tải chi tiết phiếu.");
  }
}

export const GET = guardRoute("assistant.use", getHandler);
