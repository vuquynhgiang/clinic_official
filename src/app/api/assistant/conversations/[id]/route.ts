import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { deleteConversation, getConversation } from "@/server/assistant/application/conversation-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

async function getHandler(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    return Response.json({ conversation: await getConversation({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, (await params).id) });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_conversation_get_unhandled_error", error, "Không thể mở cuộc trò chuyện.");
  }
}

async function deleteHandler(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    await deleteConversation({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, (await params).id);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_conversation_delete_unhandled_error", error, "Không thể xóa cuộc trò chuyện.");
  }
}

export const GET = guardRoute("assistant.use", getHandler);
export const DELETE = guardRoute("assistant.use", deleteHandler);
