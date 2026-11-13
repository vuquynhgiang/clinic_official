import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { confirmPendingDocument } from "@/server/assistant/application/pending-documents";
import { InventoryDocumentDomainError } from "@/server/inventory/domain/inventory-document-command";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Duyệt phiếu kho đang nháp. Chỉ do người dùng bấm nút Duyệt; bắt buộc có Idempotency-Key. */
async function postHandler(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const key = request.headers.get("Idempotency-Key")?.trim();
  if (!key) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thiếu header Idempotency-Key." } }, { status: 400 });
  try {
    const { kind, id } = await params;
    const result = await confirmPendingDocument({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, kind, id, key);
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof AssistantDomainError || error instanceof InventoryDocumentDomainError || error instanceof InventoryReceiptDomainError || error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_pending_document_confirm_unhandled_error", error, "Không thể duyệt phiếu.");
  }
}

export const POST = guardRoute("assistant.use", postHandler);
