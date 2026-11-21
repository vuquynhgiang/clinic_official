import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { createAssistantLlmClient } from "@/server/assistant/application/gemini-llm-client";
import { LlmConfigurationError } from "@/server/assistant/application/llm-client";
import { ChatRequestSchema, runChat, type AssistantEvent } from "@/server/assistant/application/orchestrator";
import { takeRateLimitSlot } from "@/server/assistant/application/rate-limit";
import { appendMessages, ensureConversation } from "@/server/assistant/application/conversation-service";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { domainErrorResponse } from "@/server/shared/domain-error";
import type { AssistantCard } from "@/server/assistant/domain/assistant-types";
import { guardRoute } from "@/server/authz/guards";
import { getCreditLimit, getUsageSummary, recordUsage } from "@/server/assistant/application/usage-service";
import { tenantEnv } from "@/server/tenancy/tenant-config";

export const runtime = "nodejs";
export const maxDuration = 180;

const DEFAULT_RATE_LIMIT_PER_MINUTE = 20;

function jsonError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Chat với trợ lý: trả luồng SSE gồm các sự kiện tool_call, card, text, error, done. */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return jsonError(401, "UNAUTHORIZED", "Vui lòng đăng nhập lại.");
  if (tenantEnv().ASSISTANT_ENABLED !== "true") return jsonError(503, "ASSISTANT_DISABLED", "Trợ lý AI chưa được bật. Liên hệ quản trị để bật tính năng này.");
  const limit = Number(process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE) || DEFAULT_RATE_LIMIT_PER_MINUTE;
  if (!takeRateLimitSlot(`chat:${doctor.id}`, limit)) return jsonError(429, "RATE_LIMITED", "Bạn gửi quá nhanh, thử lại sau ít phút.");
  let body: unknown;
  try { body = await request.json(); } catch { return jsonError(400, "VALIDATION_ERROR", "JSON request không hợp lệ."); }
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Yêu cầu không hợp lệ.");
  let llm;
  try { llm = createAssistantLlmClient(); } catch (error) {
    if (error instanceof LlmConfigurationError) return jsonError(503, "ASSISTANT_NOT_CONFIGURED", "Trợ lý AI chưa được cấu hình khóa mô hình.");
    throw error;
  }
  // Hết credit trong tháng thì chặn trước khi ghi câu hỏi hay gọi mô hình; lượt đang chạy dở thì được chạy hết.
  const creditLimit = await getCreditLimit(getPrismaClient());
  const usageBefore = await getUsageSummary(getPrismaClient(), doctor.id, creditLimit);
  if (usageBefore.exhausted) return Response.json({ error: { code: "CREDITS_EXHAUSTED", message: "Bạn đã dùng hết credit Trợ lý AI của tháng này." }, usage: usageBefore }, { status: 429 });
  const context = { actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date(), conversationId: crypto.randomUUID() };
  const uploads = parsed.data.uploadIds.length > 0 ? await context.prisma.assistantUpload.findMany({ where: { id: { in: parsed.data.uploadIds }, doctorId: doctor.id }, select: { fileName: true } }) : [];
  const attachmentNames = uploads.map((upload) => upload.fileName);
  // Lưu lịch sử: câu hỏi của người dùng được ghi ngay (kể cả khi lượt trả lời lỗi hoặc người dùng rời đi); trả lời ghi sau khi chạy xong.
  let conversation: { id: string; title: string; created: boolean };
  try {
    conversation = await ensureConversation(context, parsed.data.conversationId, parsed.data.message);
    await appendMessages(context, conversation.id, [{ role: "user", text: parsed.data.message, attachments: attachmentNames }]);
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    throw error;
  }
  const encoder = new TextEncoder();
  // Người dùng đóng tab/ngắt kết nối: controller của stream đã đóng nên enqueue sẽ ném lỗi; dừng gửi và hủy vòng lặp LLM thay vì chạy tiếp.
  const abort = new AbortController();
  let closed = false;
  const stopChat = () => { closed = true; abort.abort(); };
  request.signal.addEventListener("abort", stopChat, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reply: { text: string; cards: AssistantCard[]; error: string | null } = { text: "", cards: [], error: null };
      const emit = (event: AssistantEvent) => {
        if (event.type === "text") reply.text = event.text;
        else if (event.type === "card") reply.cards.push(event.card);
        else if (event.type === "error") reply.error = event.message;
        if (closed) return;
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { stopChat(); }
      };
      emit({ type: "conversation", id: conversation.id, title: conversation.title });
      try {
        await runChat({ llm, context, request: parsed.data, emit, signal: abort.signal, timeoutMs: (Number(process.env.ASSISTANT_TURN_TIMEOUT_SECONDS) || 120) * 1000, maxIterations: Number(process.env.ASSISTANT_MAX_TOOL_ITERATIONS) || undefined, onUsage: (usage) => recordUsage(context.prisma, { doctorId: doctor.id, conversationId: conversation.id, ...usage }) });
      } finally {
        try { emit({ type: "usage", summary: await getUsageSummary(context.prisma, doctor.id, creditLimit) }); } catch { /* số dư sẽ tự cập nhật ở lần tải sau */ }
        try { await appendMessages(context, conversation.id, [{ role: "assistant", text: reply.text, cards: reply.cards, error: reply.error }]); } catch (error) { console.error("assistant_conversation_save_failed", { errorName: error instanceof Error ? error.name : "UnknownError" }); }
        request.signal.removeEventListener("abort", stopChat);
        if (!closed) { closed = true; try { controller.close(); } catch { /* stream đã đóng */ } }
      }
    },
    cancel() { stopChat(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}

export const POST = guardRoute("assistant.use", postHandler);
