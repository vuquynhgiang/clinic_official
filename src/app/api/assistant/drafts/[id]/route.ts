import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { getDraftView, updateDraft } from "@/server/assistant/application/draft-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function authorized() {
  const doctor = await getCurrentDoctor();
  return doctor ? { actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() } : null;
}
const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
function failure(error: unknown) {
  if (error instanceof AssistantDomainError) return domainErrorResponse(error);
  return internalErrorResponse("assistant_draft_unhandled_error", error, "Không thể xử lý phiếu nháp.");
}

async function getHandler(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const context = await authorized();
  if (!context) return unauthorized();
  try { return Response.json({ draft: await getDraftView(context, (await params).id) }); } catch (error) { return failure(error); }
}

/** Sửa số lượng, lô, hạn dùng, giá hoặc xóa dòng trước khi xác nhận. */
async function patchHandler(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const context = await authorized();
  if (!context) return unauthorized();
  try {
    const body = await request.json().catch(() => null);
    return Response.json({ draft: await updateDraft(context, (await params).id, body) });
  } catch (error) { return failure(error); }
}

export const GET = guardRoute("assistant.use", getHandler);
export const PATCH = guardRoute("assistant.use", patchHandler);
