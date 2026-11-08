import type { Prisma } from "@/generated/prisma/client";
import type { AssistantCard, ToolContext } from "../domain/assistant-types";
import { AssistantDomainError } from "../domain/permissions";
import { getDraftView } from "./draft-service";
import { refreshPendingStatuses } from "./pending-documents";

export type ConversationSummary = { id: string; title: string; updatedAt: string };
export type StoredMessage = { id: string; role: "user" | "assistant"; text: string; cards: AssistantCard[]; error: string | null; attachments: string[]; createdAt: string };
export type ConversationView = { id: string; title: string; messages: StoredMessage[] };

export const MAX_CONVERSATIONS_LISTED = 50;
const TITLE_MAX = 60;

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/** Tiêu đề lấy từ câu hỏi đầu tiên: gọn một dòng, tối đa 60 ký tự. */
export function titleFromMessage(message: string): string {
  const flat = message.replace(/\s+/g, " ").trim();
  const title = flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX - 1).trimEnd()}…` : flat;
  return title || "Cuộc trò chuyện mới";
}

/** PostgreSQL JSONB không nhận ký tự NUL (\u0000): bỏ trước khi lưu. */
const clean = (value: string) => value.replace(/\u0000/g, "");
const cleanJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value).replace(/\\u0000/g, "")) as Prisma.InputJsonValue;

export async function listConversations(ctx: ToolContext): Promise<ConversationSummary[]> {
  const rows = await ctx.prisma.assistantConversation.findMany({
    where: { doctorId: ctx.actor.doctorId }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: MAX_CONVERSATIONS_LISTED,
    select: { id: true, title: true, updatedAt: true },
  });
  return rows.map((row) => ({ id: row.id, title: row.title, updatedAt: row.updatedAt.toISOString() }));
}

async function loadOwnedConversation(ctx: ToolContext, id: string) {
  const row = isUuid(id) ? await ctx.prisma.assistantConversation.findUnique({ where: { id } }) : null;
  // Không phân biệt "không tồn tại" và "của người khác" để không lộ sự tồn tại của cuộc trò chuyện.
  if (!row || row.doctorId !== ctx.actor.doctorId) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy cuộc trò chuyện.");
  return row;
}

/** Trả về cuộc trò chuyện hiện có (đúng chủ) hoặc tạo mới với tiêu đề từ câu đầu tiên. */
export async function ensureConversation(ctx: ToolContext, conversationId: string | undefined, firstMessage: string): Promise<{ id: string; title: string; created: boolean }> {
  if (conversationId) {
    const row = await loadOwnedConversation(ctx, conversationId);
    return { id: row.id, title: row.title, created: false };
  }
  const created = await ctx.prisma.assistantConversation.create({ data: { doctorId: ctx.actor.doctorId, title: titleFromMessage(firstMessage) } });
  return { id: created.id, title: created.title, created: true };
}

export type NewMessage = { role: "user" | "assistant"; text?: string; cards?: AssistantCard[]; error?: string | null; attachments?: string[] };

export async function appendMessages(ctx: ToolContext, conversationId: string, messages: NewMessage[]): Promise<void> {
  const conversation = await loadOwnedConversation(ctx, conversationId);
  const base = Date.now();
  await ctx.prisma.$transaction([
    // createdAt lệch nhau 1ms theo thứ tự để sắp xếp ổn định ngay cả khi lưu cùng lúc.
    ...messages.map((message, index) => ctx.prisma.assistantMessage.create({
      data: {
        conversationId: conversation.id, role: message.role, text: clean(message.text ?? ""), error: message.error ? clean(message.error) : null,
        cards: message.cards?.length ? cleanJson(message.cards) : undefined, attachments: message.attachments?.length ? cleanJson(message.attachments) : undefined,
        createdAt: new Date(base + index),
      },
    })),
    ctx.prisma.assistantConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } }),
  ]);
}

/** Mở lại cuộc trò chuyện: thẻ phiếu nháp và thẻ phiếu chờ duyệt được làm mới theo trạng thái hiện tại (đã xác nhận/hủy/hết hạn), thẻ khác giữ nguyên số liệu lúc hỏi. */
export async function getConversation(ctx: ToolContext, id: string): Promise<ConversationView> {
  const conversation = await loadOwnedConversation(ctx, id);
  const rows = await ctx.prisma.assistantMessage.findMany({ where: { conversationId: conversation.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const messages: StoredMessage[] = [];
  for (const row of rows) {
    const cards = Array.isArray(row.cards) ? (row.cards as unknown as AssistantCard[]) : [];
    const refreshed: AssistantCard[] = [];
    for (const card of cards) {
      if (card.type === "draft") {
        try { refreshed.push({ type: "draft", draft: await getDraftView(ctx, card.draft.id) }); } catch { refreshed.push(card); }
      } else if (card.type === "pending") {
        refreshed.push({ ...card, items: await refreshPendingStatuses(ctx.prisma, card.items) });
      } else refreshed.push(card);
    }
    messages.push({
      id: row.id, role: row.role === "user" ? "user" : "assistant", text: row.text, cards: refreshed, error: row.error,
      attachments: Array.isArray(row.attachments) ? (row.attachments as unknown as string[]) : [], createdAt: row.createdAt.toISOString(),
    });
  }
  return { id: conversation.id, title: conversation.title, messages };
}

export async function deleteConversation(ctx: ToolContext, id: string): Promise<void> {
  const conversation = await loadOwnedConversation(ctx, id);
  await ctx.prisma.assistantConversation.delete({ where: { id: conversation.id } });
}
