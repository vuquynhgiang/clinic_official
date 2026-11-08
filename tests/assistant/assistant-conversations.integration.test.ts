import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const llmState = vi.hoisted(() => ({ reply: "Xin chào, tôi có thể giúp gì?", fail: false }));
vi.mock("@/server/assistant/application/gemini-llm-client", () => ({
  createAssistantLlmClient: () => ({
    name: "fake",
    async generate() {
      if (llmState.fail) throw new Error("quota");
      return { text: llmState.reply, toolCalls: [] };
    },
  }),
}));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

import { POST as chatRoute } from "@/app/api/assistant/chat/route";
import { GET as listRoute } from "@/app/api/assistant/conversations/route";
import { DELETE as deleteRoute, GET as getRoute } from "@/app/api/assistant/conversations/[id]/route";
import { POST as runSuggestionRoute } from "@/app/api/assistant/suggestions/[id]/run/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resolveAssistantActor } from "@/server/assistant/domain/permissions";
import type { ToolContext } from "@/server/assistant/domain/assistant-types";
import { appendMessages, deleteConversation, ensureConversation, getConversation, listConversations, titleFromMessage } from "@/server/assistant/application/conversation-service";
import { resetRateLimits } from "@/server/assistant/application/rate-limit";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctor: { id: string; displayName: string };
let other: { id: string; displayName: string };

const ctx = (who = doctor): ToolContext => ({ actor: resolveAssistantActor(who), prisma, now: new Date() });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const originalEnv = { enabled: process.env.ASSISTANT_ENABLED, key: process.env.GEMINI_API_KEY };

async function readEvents(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text();
  return text.split("\n\n").filter((part) => part.startsWith("data: ")).map((part) => JSON.parse(part.slice(6)) as Record<string, unknown>);
}
const chat = (body: unknown) => chatRoute(new Request("http://localhost/api/assistant/chat", { method: "POST", body: JSON.stringify(body) }));

beforeEach(async () => {
  await resetTestDatabase(prisma); mockedDoctor.mockReset(); resetRateLimits();
  process.env.ASSISTANT_ENABLED = "true"; process.env.GEMINI_API_KEY = "test-key";
  llmState.reply = "Xin chào, tôi có thể giúp gì?"; llmState.fail = false;
  const [a, b] = await Promise.all(["a", "b"].map((name) => prisma.doctorAccount.create({ data: { username: `doctor-${name}-${randomUUID()}`, displayName: `Bác sĩ ${name}`, passwordHash: "hash" } })));
  doctor = { id: a.id, displayName: a.displayName }; other = { id: b.id, displayName: b.displayName };
  mockedDoctor.mockResolvedValue(doctor as never);
});
afterAll(async () => {
  process.env.ASSISTANT_ENABLED = originalEnv.enabled; process.env.GEMINI_API_KEY = originalEnv.key;
  await resetTestDatabase(prisma); await disconnectPrisma();
});

describe("Lưu lịch sử trò chuyện", () => {
  it("tiêu đề gọn từ câu đầu; lưu theo thứ tự; bỏ ký tự NUL", async () => {
    expect(titleFromMessage("   Tồn   kho \n paracetamol  ")).toBe("Tồn kho paracetamol");
    expect(titleFromMessage("x".repeat(200))).toHaveLength(60);
    const conversation = await ensureConversation(ctx(), undefined, "Tra tồn paracetamol");
    await appendMessages(ctx(), conversation.id, [{ role: "user", text: "Tra tồn paracetamol" }, { role: "assistant", text: "Còn 7 viên\u0000", cards: [{ type: "text", text: "ghi chú\u0000" }] }]);
    const view = await getConversation(ctx(), conversation.id);
    expect(view.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(view.messages[1].text).toBe("Còn 7 viên");
    expect(JSON.stringify(view.messages[1].cards)).not.toContain("\\u0000");
  });

  it("chỉ chủ sở hữu thấy, mở, thêm hoặc xóa; id lạ hoặc không phải uuid đều NOT_FOUND", async () => {
    const mine = await ensureConversation(ctx(), undefined, "việc của tôi");
    await appendMessages(ctx(), mine.id, [{ role: "user", text: "bí mật" }]);
    expect(await listConversations(ctx(other))).toEqual([]);
    await expect(getConversation(ctx(other), mine.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(appendMessages(ctx(other), mine.id, [{ role: "user", text: "chen vào" }])).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteConversation(ctx(other), mine.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(ensureConversation(ctx(other), mine.id, "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getConversation(ctx(), "not-a-uuid")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await prisma.assistantMessage.count({ where: { conversationId: mine.id } })).toBe(1);
  });

  it("danh sách mới cập nhật nhất lên đầu; xóa cuộc trò chuyện xóa luôn tin nhắn", async () => {
    const first = await ensureConversation(ctx(), undefined, "cũ");
    await appendMessages(ctx(), first.id, [{ role: "user", text: "cũ" }]);
    const second = await ensureConversation(ctx(), undefined, "mới");
    await appendMessages(ctx(), second.id, [{ role: "user", text: "mới" }]);
    expect((await listConversations(ctx())).map((item) => item.title)).toEqual(["mới", "cũ"]);
    await appendMessages(ctx(), first.id, [{ role: "assistant", text: "trả lời" }]);
    expect((await listConversations(ctx())).map((item) => item.title)).toEqual(["cũ", "mới"]);
    await deleteConversation(ctx(), first.id);
    expect(await prisma.assistantMessage.count({ where: { conversationId: first.id } })).toBe(0);
    expect((await listConversations(ctx())).map((item) => item.title)).toEqual(["mới"]);
  });
});

describe("API lịch sử", () => {
  it("cần đăng nhập", async () => {
    mockedDoctor.mockResolvedValue(null as never);
    expect((await listRoute()).status).toBe(401);
    expect((await getRoute(new Request("http://localhost/x"), params(randomUUID()))).status).toBe(401);
    expect((await deleteRoute(new Request("http://localhost/x", { method: "DELETE" }), params(randomUUID()))).status).toBe(401);
  });

  it("chat tạo cuộc trò chuyện, lưu cả câu hỏi và trả lời; gửi tiếp với conversationId thì nối vào cùng cuộc", async () => {
    const first = await chat({ message: "Xin chào trợ lý" });
    const events = await readEvents(first);
    expect(events[0]).toMatchObject({ type: "conversation", title: "Xin chào trợ lý" });
    const id = events[0].id as string;
    expect(events.some((event) => event.type === "text")).toBe(true);

    llmState.reply = "Vâng, đã rõ.";
    await readEvents(await chat({ message: "Cảm ơn", conversationId: id }));
    const view = await getConversation(ctx(), id);
    expect(view.messages.map((message) => [message.role, message.text])).toEqual([
      ["user", "Xin chào trợ lý"], ["assistant", "Xin chào, tôi có thể giúp gì?"], ["user", "Cảm ơn"], ["assistant", "Vâng, đã rõ."],
    ]);
    expect(await prisma.assistantConversation.count()).toBe(1);

    const listed = (await (await listRoute()).json()) as { items: { id: string }[] };
    expect(listed.items.map((item) => item.id)).toEqual([id]);
    const opened = (await (await getRoute(new Request("http://localhost/x"), params(id))).json()) as { conversation: { messages: unknown[] } };
    expect(opened.conversation.messages).toHaveLength(4);
  });

  it("LLM lỗi: câu hỏi vẫn được lưu kèm thông báo lỗi để xem lại", async () => {
    llmState.fail = true;
    const events = await readEvents(await chat({ message: "Hỏi khi hệ thống lỗi" }));
    const id = events[0].id as string;
    const view = await getConversation(ctx(), id);
    expect(view.messages).toHaveLength(2);
    expect(view.messages[0]).toMatchObject({ role: "user", text: "Hỏi khi hệ thống lỗi" });
    expect(view.messages[1].error).toContain("Trợ lý đang gặp sự cố");
  });

  it("không chat được vào cuộc trò chuyện của người khác", async () => {
    const theirs = await ensureConversation(ctx(other), undefined, "của họ");
    const response = await chat({ message: "chen vào", conversationId: theirs.id });
    expect(response.status).toBe(404);
    expect(await prisma.assistantMessage.count({ where: { conversationId: theirs.id } })).toBe(0);
  });

  it("chạy gợi ý có body thì lưu vào lịch sử, không body vẫn chạy bình thường", async () => {
    const plain = await runSuggestionRoute(new Request("http://localhost/x", { method: "POST" }), params("low-stock"));
    expect(plain.status).toBe(200);
    expect(await prisma.assistantConversation.count()).toBe(0);
    const saved = await runSuggestionRoute(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ title: "Hàng nào dưới mức tồn tối thiểu?" }) }), params("low-stock"));
    const body = (await saved.json()) as { conversation: { id: string } | null };
    expect(body.conversation?.id).toBeTruthy();
    const view = await getConversation(ctx(), body.conversation!.id);
    expect(view.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(view.messages[1].cards.length).toBeGreaterThan(0);
  });

  it("xóa qua API trả 204 và mở lại thì 404", async () => {
    const conversation = await ensureConversation(ctx(), undefined, "tạm");
    expect((await deleteRoute(new Request("http://localhost/x", { method: "DELETE" }), params(conversation.id))).status).toBe(204);
    expect((await getRoute(new Request("http://localhost/x"), params(conversation.id))).status).toBe(404);
  });
});
