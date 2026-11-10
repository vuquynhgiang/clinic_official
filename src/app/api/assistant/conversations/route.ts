import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { listConversations } from "@/server/assistant/application/conversation-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Danh sách cuộc trò chuyện của chính người dùng, mới cập nhật nhất trước. */
async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    return Response.json({ items: await listConversations({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }) });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_conversations_list_unhandled_error", error, "Không thể tải lịch sử trò chuyện.");
  }
}

export const GET = guardRoute("assistant.use", getHandler);
