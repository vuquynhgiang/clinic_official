import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { appendMessages, ensureConversation } from "@/server/assistant/application/conversation-service";
import { runSuggestion } from "@/server/assistant/application/suggestions";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Chạy gợi ý dạng `run`: gọi thẳng tool nghiệp vụ, không qua LLM. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const { id } = await context.params;
    const ctx = { actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() };
    // Body tùy chọn: { conversationId, title } để lưu lượt chạy vào lịch sử; không có body vẫn chạy bình thường.
    const body = (await request.json().catch(() => ({}))) as { conversationId?: unknown; title?: unknown };
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : undefined;
    const title = typeof body.title === "string" ? body.title.slice(0, 200) : "";
    const { result, card } = await runSuggestion(id, ctx);
    if (result.status === "denied") return Response.json({ error: { code: "FORBIDDEN", message: result.message } }, { status: 403 });
    if (result.status === "error") return Response.json({ error: { code: "INTERNAL_ERROR", message: result.message } }, { status: 500 });
    let saved: { id: string; title: string } | null = null;
    if (title) {
      const conversation = await ensureConversation(ctx, conversationId, title);
      await appendMessages(ctx, conversation.id, [{ role: "user", text: title }, { role: "assistant", cards: card ? [card] : [] }]);
      saved = { id: conversation.id, title: conversation.title };
    }
    return Response.json({ card, conversation: saved });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_suggestion_run_unhandled_error", error, "Không thể chạy gợi ý.");
  }
}

export const POST = guardRoute("assistant.use", postHandler);
