"use client";
/* eslint-disable @next/next/no-img-element -- logo theo phòng khám tải từ API (/api/settings/brand/logo); bộ tối ưu ảnh của Next không gọi được đường dẫn có tenant. */

import { useBrandLogo } from "@/app/components/brand";
import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Alert, Button, Drawer, Dropdown, Empty, Flex, Input, Popconfirm, Progress, Skeleton, Spin, Table, Tooltip, Typography } from "antd";
import { ArrowRightOutlined, ArrowUpOutlined, CloseCircleFilled, DeleteOutlined, PaperClipOutlined, PlusOutlined } from "@ant-design/icons";
import type { DraftView } from "@/server/assistant/domain/draft-types";
import type { AssistantUsageSummary } from "@/shared/assistant-credits";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { ChatText } from "./chat-text";
import { DraftCard } from "./draft-card";
import { PendingDocumentsCard } from "./pending-documents-card";
import { ReportChatCard, type ReportCardData } from "./report-chat-card";
import type { PendingDocumentSummary } from "@/server/assistant/domain/pending-types";

const { Text } = Typography;

type CellValue = string | number | null;
type Card =
  | { type: "table"; title: string; columns: { key: string; label: string; align?: "right" }[]; rows: Record<string, CellValue>[]; note?: string }
  | { type: "stats"; title: string; items: { label: string; value: CellValue }[]; note?: string }
  | { type: "text"; text: string }
  | { type: "draft"; draft: DraftView }
  | { type: "pending"; title: string; note?: string; items: PendingDocumentSummary[] }
  | ReportCardData;
type Suggestion = { id: string; command: string; category: string; title: string; toolLabel: string; mode: "run" | "prefill"; prefill?: string; opensUpload?: boolean };
type Attachment = { id: string; fileName: string };
const MAX_ATTACHMENTS = 3;
type SuggestionsResponse = { displayName: string; categories: { key: string; label: string }[]; suggestions: Suggestion[] };
type ConversationSummary = { id: string; title: string; updatedAt: string };
type ChatEvent = { type: "conversation"; id: string; title: string } | { type: "text"; text: string } | { type: "tool_call"; name: string; label: string } | { type: "card"; card: Card } | { type: "error"; message: string } | { type: "usage"; summary: AssistantUsageSummary } | { type: "done" };
type Message = { id: number; role: "user" | "assistant"; text: string; cards: Card[]; working: string | null; error: string | null; attachments?: string[] };

const MAX_HISTORY = 20;
let nextId = 1;

async function readError(response: Response, fallback: string): Promise<string> {
  try { return ((await response.json()) as { error?: { message?: string } }).error?.message ?? fallback; } catch { return fallback; }
}

const fmtCredits = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

/** Vòng tiến trình % hạn mức đã dùng cạnh nút gửi: 0% đầu tháng, 100% khi hết. Gói không giới hạn thì giữ 0%. */
function CreditRing({ usage }: { usage: AssistantUsageSummary | null }) {
  if (!usage) return null;
  const percent = usage.limit === null ? 0 : usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 100;
  const tip = usage.limit === null ? `Không giới hạn · đã dùng ${fmtCredits(usage.used)} credit tháng này` : `Đã dùng ${fmtCredits(usage.used)}/${fmtCredits(usage.limit)} credit · làm mới ${formatDateOnlyVi(usage.resetsOn)}`;
  return (
    <Tooltip title={tip}>
      <span className="assistant-ring" role="img" aria-label={`Đã dùng ${percent}% hạn mức. ${tip}`}>
        <span className="assistant-ring-text">{percent}%</span>
        <Progress type="circle" percent={percent} size={26} strokeWidth={12} showInfo={false} status={usage.exhausted ? "exception" : "normal"} strokeColor={usage.exhausted ? undefined : "var(--primary)"} railColor="var(--line)" />
      </span>
    </Tooltip>
  );
}

/** Phần "Hạn mức còn lại" trong menu +: tiêu đề bên trái, vòng % đã dùng bên phải cùng dòng; gói có hạn mức thì thêm dòng chi tiết còn lại/làm mới. */
function CreditQuota({ usage }: { usage: AssistantUsageSummary | null }) {
  return (
    <div style={{ display: "grid", gap: 2 }}>
      <Flex justify="space-between" align="center" gap={8}>
        <Text strong style={{ fontSize: 12 }}>Hạn mức còn lại</Text>
        <CreditRing usage={usage} />
      </Flex>
      {usage && usage.limit !== null ? <Text type="secondary" style={{ fontSize: 12 }}>{usage.exhausted ? "Đã hết credit · " : ""}Làm mới {formatDateOnlyVi(usage.resetsOn)}</Text> : null}
    </div>
  );
}

function ResultCard({ card }: { card: Card }) {
  if (card.type === "text") return <ChatText text={card.text} />;
  if (card.type === "draft") return <DraftCard draft={card.draft} />;
  if (card.type === "report") return <ReportChatCard card={card} />;
  if (card.type === "pending") return <PendingDocumentsCard title={card.title} note={card.note} items={card.items} />;
  if (card.type === "stats") {
    return (
      <div className="assistant-card">
        <Text strong className="assistant-card-title">{card.title}</Text>
        <Flex gap={24} wrap style={{ marginTop: 8 }}>{card.items.map((item) => <div key={item.label}><Text type="secondary">{item.label}</Text><div><Text strong>{item.value ?? "—"}</Text></div></div>)}</Flex>
        {card.note ? <Text type="secondary" style={{ display: "block", marginTop: 8 }}>{card.note}</Text> : null}
      </div>
    );
  }
  return (
    <div className="assistant-card">
      <Text strong className="assistant-card-title">{card.title}</Text>
      {card.rows.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu." /> : (
        <Table className="assistant-minimal-table"
          size="small" pagination={false} style={{ marginTop: 8 }} scroll={{ x: "max-content" }} rowKey="__rowKey" dataSource={card.rows.map((row, index) => ({ ...row, __rowKey: String(index) }))}
          columns={card.columns.map((column) => ({ title: column.label, dataIndex: column.key, align: column.align, render: (value: CellValue) => value ?? "—" }))}
        />
      )}
      {card.note ? <Text type="secondary" style={{ display: "block", marginTop: 8 }}>{card.note}</Text> : null}
    </div>
  );
}

const TASKS_TAB = "can_lam";

export function AssistantWorkspace({ tasksPanel, taskCount = 0, chatEnabled = true }: { chatEnabled?: boolean; tasksPanel?: ReactNode; taskCount?: number } = {}) {
  const logoUrl = useBrandLogo();
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState(tasksPanel ? TASKS_TAB : "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<AssistantUsageSummary | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attachError, setAttachError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<{ focus: () => void } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ConversationSummary[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [commandIndex, setCommandIndex] = useState(0);
  const [commandsClosed, setCommandsClosed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadSuggestions = useCallback(async () => {
    setLoadError("");
    try {
      const response = await fetch("/api/assistant/suggestions");
      if (!response.ok) throw new Error(await readError(response, "Không thể tải gợi ý."));
      const body = (await response.json()) as SuggestionsResponse;
      setData(body);
      setCategory((current) => current || body.categories[0]?.key || "");
    } catch (caught) { setLoadError(caught instanceof Error ? caught.message : "Không thể tải gợi ý."); }
  }, []);

  useEffect(() => { if (chatEnabled) void loadSuggestions(); }, [chatEnabled, loadSuggestions]);
  useEffect(() => {
    if (!chatEnabled) return;
    void fetch("/api/assistant/usage").then((response) => (response.ok ? response.json() : null)).then((body: { usage?: AssistantUsageSummary } | null) => { if (body?.usage) setUsage(body.usage); }).catch(() => undefined);
  }, [chatEnabled]);
  useEffect(() => () => abortRef.current?.abort(), []);
  // Luôn cuộn xuống cuối khi có tin mới; chừa chỗ cho ô nhập dính đáy để câu trả lời không bị che.
  const scrollToBottom = useCallback((smooth: boolean) => {
    const end = bottomRef.current;
    if (!end) return;
    const composerHeight = document.querySelector<HTMLElement>(".assistant-thread .assistant-composer")?.offsetHeight ?? 0;
    end.style.scrollMarginBottom = `${composerHeight + 46}px`;
    end.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "end" });
  }, []);
  useEffect(() => { scrollToBottom(true); }, [messages, scrollToBottom]);
  // Thẻ biểu đồ/bảng đổi chiều cao sau khi vẽ: trong lúc trợ lý đang trả lời (và ngay sau đó) tiếp tục bám đáy.
  const followRef = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const hasMessages = messages.length > 0;
  useEffect(() => {
    if (busy) { followRef.current = true; return; }
    const timer = window.setTimeout(() => { followRef.current = false; }, 2500);
    return () => window.clearTimeout(timer);
  }, [busy]);
  useEffect(() => {
    const list = messagesRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (followRef.current) scrollToBottom(false); });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasMessages, scrollToBottom]);

  const patchAssistant = useCallback((id: number, update: (message: Message) => Message) => {
    setMessages((current) => current.map((message) => (message.id === id ? update(message) : message)));
  }, []);

  async function attach(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true); setAttachError("");
    try {
      for (const file of Array.from(files).slice(0, MAX_ATTACHMENTS - attachments.length)) {
        const form = new FormData();
        form.append("file", file);
        const response = await fetch("/api/assistant/uploads", { method: "POST", body: form });
        if (!response.ok) throw new Error(await readError(response, "Không thể tải ảnh lên."));
        const saved = (await response.json()) as Attachment;
        setAttachments((current) => [...current, saved]);
      }
      setInput((current) => current.trim() || "Tạo phiếu nhập kho từ ảnh chứng từ này");
    } catch (caught) { setAttachError(caught instanceof Error ? caught.message : "Không thể tải ảnh lên."); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const history = messages.filter((message) => message.text && !message.error).slice(-MAX_HISTORY).map((message) => ({ role: message.role, content: message.text }));
    const assistantId = nextId++;
    const sentAttachments = attachments;
    setMessages((current) => [...current, { id: nextId++, role: "user", text: content, cards: [], working: null, error: null, attachments: sentAttachments.map((item) => item.fileName) }, { id: assistantId, role: "assistant", text: "", cards: [], working: "Đang suy nghĩ...", error: null }]);
    setInput(""); setAttachments([]); setAttachError(""); setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/assistant/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: content, history, uploadIds: sentAttachments.map((item) => item.id), conversationId: conversationId ?? undefined }), signal: controller.signal });
      if (response.status === 429) {
        const body = (await response.clone().json().catch(() => null)) as { error?: { code?: string }; usage?: AssistantUsageSummary } | null;
        if (body?.error?.code === "CREDITS_EXHAUSTED" && body.usage) setUsage(body.usage);
      }
      if (!response.ok || !response.body) throw new Error(await readError(response, "Không thể gửi tin nhắn."));
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handle = (event: ChatEvent) => {
        if (event.type === "conversation") { setConversationId(event.id); setHistory(null); }
        else if (event.type === "tool_call") patchAssistant(assistantId, (m) => ({ ...m, working: `Đang chạy: ${event.label}...` }));
        else if (event.type === "card") patchAssistant(assistantId, (m) => ({ ...m, cards: [...m.cards, event.card] }));
        else if (event.type === "text") patchAssistant(assistantId, (m) => ({ ...m, text: event.text, working: null }));
        else if (event.type === "usage") setUsage(event.summary);
        else if (event.type === "error") patchAssistant(assistantId, (m) => ({ ...m, error: event.message, working: null }));
        else patchAssistant(assistantId, (m) => ({ ...m, working: null }));
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) if (part.startsWith("data: ")) handle(JSON.parse(part.slice(6)) as ChatEvent);
      }
      patchAssistant(assistantId, (m) => ({ ...m, working: null }));
    } catch (caught) {
      if (controller.signal.aborted) return;
      patchAssistant(assistantId, (m) => ({ ...m, working: null, error: caught instanceof Error ? caught.message : "Không thể gửi tin nhắn." }));
    } finally { setBusy(false); }
  }

  /** Gợi ý `run`: gọi thẳng tool qua API, không qua LLM. */
  async function runSuggestion(suggestion: Suggestion) {
    if (busy) return;
    const assistantId = nextId++;
    setMessages((current) => [...current, { id: nextId++, role: "user", text: suggestion.title, cards: [], working: null, error: null }, { id: assistantId, role: "assistant", text: "", cards: [], working: `Đang chạy: ${suggestion.toolLabel}...`, error: null }]);
    setBusy(true);
    try {
      const response = await fetch(`/api/assistant/suggestions/${suggestion.id}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: conversationId ?? undefined, title: suggestion.title }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể chạy gợi ý."));
      const body = (await response.json()) as { card: Card | null; conversation: { id: string } | null };
      if (body.conversation) { setConversationId(body.conversation.id); setHistory(null); }
      patchAssistant(assistantId, (m) => ({ ...m, working: null, cards: body.card ? [body.card] : [] }));
    } catch (caught) {
      patchAssistant(assistantId, (m) => ({ ...m, working: null, error: caught instanceof Error ? caught.message : "Không thể chạy gợi ý." }));
    } finally { setBusy(false); }
  }

  function pick(suggestion: Suggestion) {
    if (suggestion.mode === "run") { setInput(""); void runSuggestion(suggestion); }
    else { setInput(suggestion.prefill ?? suggestion.title); if (suggestion.opensUpload) fileRef.current?.click(); else textRef.current?.focus(); }
  }

  const loadHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const response = await fetch("/api/assistant/conversations");
      if (!response.ok) throw new Error(await readError(response, "Không thể tải lịch sử trò chuyện."));
      setHistory(((await response.json()) as { items: ConversationSummary[] }).items);
    } catch (caught) { setHistoryError(caught instanceof Error ? caught.message : "Không thể tải lịch sử trò chuyện."); }
  }, []);

  useEffect(() => { if (historyOpen && history === null) void loadHistory(); }, [historyOpen, history, loadHistory]);

  // Nút Trợ lý AI nổi (trong clinic-shell) phát sự kiện để mở lịch sử hoặc bắt đầu cuộc trò chuyện mới.
  const actionsRef = useRef({ newConversation: () => {}, openHistory: () => {} });
  useEffect(() => {
    actionsRef.current = { newConversation: () => newConversation(), openHistory: () => { setHistory(null); setHistoryOpen(true); } };
  });
  useEffect(() => {
    const onNew = () => actionsRef.current.newConversation();
    const onHistory = () => actionsRef.current.openHistory();
    window.addEventListener("thclinic:assistant-new-conversation", onNew);
    window.addEventListener("thclinic:assistant-open-history", onHistory);
    return () => { window.removeEventListener("thclinic:assistant-new-conversation", onNew); window.removeEventListener("thclinic:assistant-open-history", onHistory); };
  }, []);

  async function openConversation(id: string) {
    if (busy) return;
    try {
      const response = await fetch(`/api/assistant/conversations/${id}`);
      if (!response.ok) throw new Error(await readError(response, "Không thể mở cuộc trò chuyện."));
      const body = (await response.json()) as { conversation: { id: string; messages: { role: "user" | "assistant"; text: string; cards: Card[]; error: string | null; attachments: string[] }[] } };
      abortRef.current?.abort();
      setMessages(body.conversation.messages.map((message) => ({ id: nextId++, role: message.role, text: message.text, cards: message.cards, working: null, error: message.error, attachments: message.attachments.length ? message.attachments : undefined })));
      setConversationId(body.conversation.id);
      setInput(""); setAttachments([]); setAttachError(""); setHistoryOpen(false);
    } catch (caught) { setHistoryError(caught instanceof Error ? caught.message : "Không thể mở cuộc trò chuyện."); }
  }

  async function removeConversation(id: string) {
    try {
      const response = await fetch(`/api/assistant/conversations/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response, "Không thể xóa cuộc trò chuyện."));
      setHistory((current) => current?.filter((item) => item.id !== id) ?? null);
      if (id === conversationId) newConversation();
    } catch (caught) { setHistoryError(caught instanceof Error ? caught.message : "Không thể xóa cuộc trò chuyện."); }
  }

  function newConversation() { abortRef.current?.abort(); setConversationId(null); setMessages([]); setInput(""); setAttachments([]); setAttachError(""); setBusy(false); }
  // Bảng lệnh: hiện khi ô nhập chỉ có "/" kèm chữ cái đầu lệnh (chưa có dấu cách).
  const commandQuery = /^\/([a-z0-9_]*)$/i.exec(input);
  const commandMatches = commandQuery && data ? data.suggestions.filter((item) => item.command.startsWith(commandQuery[1].toLowerCase())) : [];
  const commandsOpen = Boolean(commandQuery) && !commandsClosed && !busy;
  const activeCommand = Math.min(commandIndex, Math.max(commandMatches.length - 1, 0));

  function onInputChange(value: string) { setInput(value); setCommandIndex(0); setCommandsClosed(false); }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (commandsOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (commandMatches.length > 0) setCommandIndex((activeCommand + (event.key === "ArrowDown" ? 1 : commandMatches.length - 1)) % commandMatches.length);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.nativeEvent.isComposing) {
        event.preventDefault();
        if (commandMatches[activeCommand]) pick(commandMatches[activeCommand]);
        return;
      }
      if (event.key === "Escape") { event.preventDefault(); setCommandsClosed(true); return; }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(input); }
  }

  const composer = (
    <div className="assistant-composer">
      {commandsOpen ? (
        <div className={`assistant-commands${messages.length > 0 ? " assistant-commands-up" : ""}`} role="listbox" aria-label="Lệnh">
          {commandMatches.length === 0 ? <div className="assistant-command-empty">Không có lệnh phù hợp</div> : commandMatches.map((item, index) => (
            <button key={item.id} type="button" role="option" aria-selected={index === activeCommand} className={`assistant-command${index === activeCommand ? " assistant-command-active" : ""}`} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setCommandIndex(index)} onClick={() => pick(item)}>
              <span className="assistant-command-name">/{item.command}</span>
              <span className="assistant-command-title">{item.title}</span>
              <span className="assistant-chip">{item.toolLabel}</span>
            </button>
          ))}
        </div>
      ) : null}
      {attachments.length > 0 ? (
        <Flex gap={6} wrap style={{ marginBottom: 8 }}>
          {attachments.map((item) => (
            <span key={item.id} className="assistant-attachment">
              <PaperClipOutlined aria-hidden /> <span className="assistant-attachment-name">{item.fileName}</span>
              <button type="button" aria-label={`Bỏ ${item.fileName}`} onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))}><CloseCircleFilled /></button>
            </span>
          ))}
        </Flex>
      ) : null}
      <div className="assistant-input-row">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => void attach(event.target.files)} />
        <Dropdown
          trigger={["click"]} placement="bottomLeft" open={plusOpen} onOpenChange={setPlusOpen}
          popupRender={() => (
            <div className="assistant-plus-menu">
              <button type="button" className="assistant-plus-item" disabled={busy || uploading || attachments.length >= MAX_ATTACHMENTS} onClick={() => { setPlusOpen(false); fileRef.current?.click(); }}><PaperClipOutlined aria-hidden /> Đính kèm ảnh chứng từ</button>
              <div className="assistant-plus-quota"><CreditQuota usage={usage} /></div>
            </div>
          )}
        >
          <Button className="assistant-attach" shape="circle" icon={<PlusOutlined />} aria-label="Thêm: đính kèm ảnh chứng từ, hạn mức còn lại" loading={uploading} />
        </Dropdown>
        <Input.TextArea variant="borderless" ref={textRef as never} value={input} onChange={(event) => onInputChange(event.target.value)} onKeyDown={onKeyDown} autoSize={{ minRows: 1, maxRows: 6 }} maxLength={4000} placeholder="Hỏi về tồn kho, báo cáo, hoặc gõ / để chọn lệnh..." aria-label="Nội dung cần hỏi" disabled={busy} />
        <Tooltip title="Gửi"><Button className="assistant-send" type="primary" shape="circle" icon={<ArrowUpOutlined />} aria-label="Gửi" loading={busy} disabled={!input.trim() || uploading || usage?.exhausted === true} onClick={() => void send(input)} /></Tooltip>
      </div>
      {attachError ? <Text type="danger" style={{ display: "block", marginTop: 6, fontSize: 12 }}>{attachError}</Text> : null}
    </div>
  );

  if (!chatEnabled) {
    // Trợ lý chưa bật: trang chủ vẫn hữu ích nhờ danh sách việc cần làm trong ngày.
    return (
      <div className="assistant-page">
        <h1 className="assistant-title" style={{ fontSize: 28, marginBottom: 4 }}>Cần làm hôm nay{taskCount > 0 ? ` (${taskCount})` : ""}</h1>
        <Text type="secondary">Trợ lý AI chưa được bật. Liên hệ quản trị để bật tính năng này.</Text>
        <div style={{ marginTop: 16 }}>{tasksPanel}</div>
        <style>{`.assistant-title { margin: 0; font-weight: 800; color: var(--ink); }`}</style>
      </div>
    );
  }

  const visibleSuggestions = data?.suggestions.filter((item) => item.category === category) ?? [];

  return (
    <div className="assistant-page">
      <Drawer title="Lịch sử trò chuyện" placement="right" size={380} open={historyOpen} onClose={() => setHistoryOpen(false)}>
        {historyError ? <Alert type="error" showIcon message={historyError} style={{ marginBottom: 12 }} /> : null}
        {history === null && !historyError ? <Skeleton active /> : history && history.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có cuộc trò chuyện nào." /> : (
          <div role="list" className="assistant-history">
            {history?.map((item) => (
              <div key={item.id} role="listitem" className={`assistant-history-item${item.id === conversationId ? " assistant-history-active" : ""}`}>
                <button type="button" className="assistant-history-open" onClick={() => void openConversation(item.id)} disabled={busy}>
                  <span className="assistant-history-title">{item.title}</span>
                  <span className="assistant-history-time">{new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(item.updatedAt))}</span>
                </button>
                <Popconfirm title="Xóa cuộc trò chuyện này?" okText="Xóa" cancelText="Hủy" okButtonProps={{ danger: true }} onConfirm={() => void removeConversation(item.id)}>
                  <Button type="text" size="small" icon={<DeleteOutlined />} aria-label={`Xóa ${item.title}`} />
                </Popconfirm>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {messages.length === 0 ? (
        <div className="assistant-empty">
          <div className="assistant-hero">
            <div className="assistant-mascot" aria-hidden>
              <svg className="assistant-sparkles" viewBox="0 0 40 40" width="40" height="40"><g stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" fill="none"><path d="M12 4 L16 12" /><path d="M24 2 L28 8" /><path d="M32 14 L38 17" /></g></svg>
              <img src={logoUrl} alt="" width={104} height={84} style={{ objectFit: "contain" }} />
              <span>Trợ lý kho</span>
            </div>
            <div>
              <h1 className="assistant-title">Hôm nay <em>làm</em> gì?</h1>
              <p className="assistant-subtitle">Tôi luôn sẵn sàng hỗ trợ bạn! <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><path d="M12 20.5C5 15.5 3 11.8 3 8.9 3 6.6 4.8 5 7 5c2 0 3.7 1.4 5 3.2C13.3 6.4 15 5 17 5c2.2 0 4 1.600 4 3.900 0 2.900-2 6.600-9 11.600z" fill="none" stroke="var(--primary)" strokeWidth="1.8" strokeLinejoin="round" /></svg></p>
            </div>
          </div>
          {composer}
          {loadError ? (
            <Alert style={{ marginTop: 16 }} type="error" showIcon message={loadError} action={<Button size="small" onClick={() => void loadSuggestions()}>Thử lại</Button>} />
          ) : !data ? <Skeleton active style={{ marginTop: 16 }} /> : (
            <>
              <Flex gap={8} wrap className="assistant-tabs" role="tablist">
                {(tasksPanel ? [{ key: TASKS_TAB, label: `Cần làm${taskCount > 0 ? ` (${taskCount})` : ""}` }, ...data.categories] : data.categories).map((item) => (
                  <button key={item.key} type="button" role="tab" aria-selected={category === item.key} className={`assistant-tab${category === item.key ? " assistant-tab-active" : ""}`} onClick={() => setCategory(item.key)}>{item.label}</button>
                ))}
              </Flex>
              {category === TASKS_TAB && tasksPanel ? tasksPanel : <div role="list" className="assistant-suggestions">
                {visibleSuggestions.map((suggestion) => (
                  <button key={suggestion.id} type="button" role="listitem" className="assistant-suggestion" onClick={() => pick(suggestion)} disabled={busy}>
                    <span className="assistant-suggestion-title">{suggestion.title}</span>
                    <span className="assistant-chip"><img src={logoUrl} alt="" width={16} height={13} style={{ objectFit: "contain" }} />{suggestion.toolLabel}</span>
                    <ArrowRightOutlined rotate={-45} aria-hidden style={{ color: "var(--muted)" }} />
                  </button>
                ))}
              </div>}
            </>
          )}
        </div>
      ) : (
        <div className="assistant-thread">
          <div className="assistant-messages" ref={messagesRef}>
            {messages.map((message) => (
              <div key={message.id} className={`assistant-message assistant-message-${message.role}`}>
                {message.text ? <div className="assistant-bubble">{message.role === "assistant" ? <ChatText text={message.text} /> : <Text style={{ whiteSpace: "pre-wrap" }}>{message.text}</Text>}{message.attachments?.length ? <div style={{ marginTop: 4 }}><PaperClipOutlined aria-hidden /> <Text type="secondary" style={{ fontSize: 12 }}>{message.attachments.join(", ")}</Text></div> : null}</div> : null}
                {message.cards.map((card, index) => <Fragment key={index}>{index > 0 ? <hr className="assistant-divider" /> : null}<ResultCard card={card} /></Fragment>)}
                {message.working ? <Flex gap={8} align="center"><Spin size="small" /><Text type="secondary">{message.working}</Text></Flex> : null}
                {message.error ? <Alert type="error" showIcon message={message.error} /> : null}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
          {composer}
        </div>
      )}
      <style>{`
        .assistant-page { max-width: 880px; margin: 0 auto; }
        .assistant-empty { position: relative; isolation: isolate; padding-top: 6vh; }
        .assistant-hero { display: flex; align-items: center; justify-content: center; gap: 28px; margin-bottom: 28px; }
        .assistant-title { margin: 0; font-size: 40px; line-height: 1.15; font-weight: 800; color: var(--ink); } .assistant-title em { font-style: normal; color: var(--primary); }
        .assistant-subtitle { display: flex; align-items: center; gap: 8px; margin: 8px 0 0; color: var(--muted); font-size: 18px; }
        .assistant-mascot { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; flex: none; color: var(--ink); font-size: 14px; font-weight: 700; }
        .assistant-sparkles { position: absolute; right: -22px; top: -12px; }
        .assistant-commands { position: absolute; left: 0; right: 0; top: calc(100% + 6px); z-index: 20; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); box-shadow: var(--shadow-md); padding: 6px; max-height: 320px; overflow-y: auto; }
        .assistant-commands-up { top: auto; bottom: calc(100% + 6px); }
        .assistant-command { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; border: 0; border-radius: 10px; background: transparent; color: var(--ink); cursor: pointer; font: inherit; font-size: 14px; text-align: left; }
        .assistant-command-active { background: var(--muted-surface); }
        .assistant-command-name { flex: none; min-width: 130px; font-weight: 600; color: var(--primary); }
        .assistant-command-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .assistant-command-empty { padding: 10px; color: var(--muted); font-size: 14px; }
        .assistant-composer { position: relative; border-radius: 24px; background: var(--surface); padding: 8px 10px 8px 12px; }
        .assistant-input-row { display: flex; align-items: center; gap: 8px; }
        .assistant-input-row textarea { flex: 1; padding: 8px 4px !important; }
        .assistant-attach.ant-btn { flex: none; width: 36px; height: 36px; border: 0; background: transparent; color: var(--muted); box-shadow: none; }
        .assistant-ring { display: inline-flex; flex: none; align-items: center; gap: 6px; margin-inline: 4px; }
        .assistant-ring-text { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
        .assistant-plus-menu { width: 280px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow-md); padding: 6px; }
        .assistant-plus-item { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; border-radius: 8px; background: transparent; color: var(--ink); cursor: pointer; padding: 8px 10px; text-align: left; font: inherit; }
        .assistant-plus-item:hover:not(:disabled) { background: var(--muted-surface); }
        .assistant-plus-item:disabled { color: var(--muted); cursor: not-allowed; }
        .assistant-plus-quota { display: grid; gap: 6px; border-top: 1px solid var(--line); margin-top: 6px; padding: 10px 10px 6px; }
        .assistant-attach.ant-btn:focus, .assistant-attach.ant-btn:active, .assistant-attach.ant-btn.ant-dropdown-open { border: 0 !important; outline: none !important; box-shadow: none !important; background: var(--muted-surface) !important; color: var(--primary) !important; }
        .assistant-attach.ant-btn:hover:not(:disabled) { background: var(--muted-surface); color: var(--primary); }
        .assistant-send.ant-btn, .assistant-attach.ant-btn { border-radius: 50% !important; }
        .assistant-send.ant-btn { flex: none; width: 36px; height: 36px; border: 0; background: color-mix(in srgb, var(--primary) 78%, var(--surface)); color: white; box-shadow: none; }
        .assistant-send.ant-btn:disabled { background: transparent; color: var(--muted); opacity: .6; }
        @property --assistant-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
        .assistant-composer { border: 1.5px solid transparent; background: linear-gradient(var(--surface), var(--surface)) padding-box, conic-gradient(from var(--assistant-angle), color-mix(in srgb, var(--primary) 35%, var(--line)) 0%, var(--primary) 12%, color-mix(in srgb, var(--primary-dark) 60%, transparent) 24%, color-mix(in srgb, var(--primary) 35%, var(--line)) 40%, color-mix(in srgb, var(--primary) 35%, var(--line)) 70%, var(--primary) 88%, color-mix(in srgb, var(--primary) 35%, var(--line)) 100%) border-box; box-shadow: 0 10px 34px color-mix(in srgb, var(--primary) 18%, transparent), var(--shadow-sm); animation: assistant-orbit 5s linear infinite; }
        @keyframes assistant-orbit { to { --assistant-angle: 360deg; } }
        .assistant-composer:focus-within { box-shadow: 0 0 26px color-mix(in srgb, var(--primary) 38%, transparent), var(--shadow-sm); }
        @media (prefers-reduced-motion: reduce) { .assistant-composer { animation: none; } }
        .assistant-composer textarea, .assistant-composer textarea:hover, .assistant-composer textarea:focus { border: 0 !important; outline: 0 !important; box-shadow: none !important; background: transparent; resize: none; padding: 0; font-size: 15px; }
        .assistant-history { display: grid; gap: 4px; }
        .assistant-history-item { display: flex; align-items: center; gap: 4px; border-radius: 12px; padding-right: 4px; }
        .assistant-history-item:hover, .assistant-history-active { background: var(--muted-surface); }
        .assistant-history-open { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; flex: 1; min-width: 0; padding: 10px 12px; border: 0; background: transparent; color: var(--ink); cursor: pointer; font: inherit; text-align: left; }
        .assistant-history-title { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 500; }
        .assistant-history-time { color: var(--muted); font-size: 12px; }
        .assistant-tabs { margin-top: 32px !important; }
        .assistant-tab { border: 0; border-radius: 999px; padding: 8px 18px; background: transparent; color: var(--muted); cursor: pointer; font: inherit; font-size: 14px; transition: background .2s, color .2s; }
        .assistant-tab:hover { color: var(--ink); }
        .assistant-tab-active, .assistant-tab-active:hover { background: var(--muted-surface); color: var(--ink); font-weight: 600; }
        .assistant-suggestions { margin-top: 8px; }
        .assistant-suggestion { display: flex; align-items: center; gap: 12px; width: 100%; padding: 16px 8px; border: 0; border-bottom: 1px solid var(--line); background: transparent; color: var(--ink); cursor: pointer; font: inherit; font-size: 14px; text-align: left; }
        .assistant-suggestion:hover:not(:disabled) { background: var(--muted-surface); }
        a.assistant-suggestion, a.assistant-suggestion:hover, a.assistant-suggestion:focus { color: var(--ink); text-decoration: none; }
        .assistant-suggestion-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .assistant-chip { display: inline-flex; align-items: center; gap: 6px; flex: none; border-radius: 999px; padding: 4px 12px 4px 8px; background: var(--muted-surface); font-size: 12px; font-weight: 600; color: var(--ink); }
        .assistant-thread { display: flex; flex-direction: column; gap: 12px; min-height: calc(100vh - 190px); }
        .assistant-thread .assistant-composer { position: sticky; bottom: 30px; z-index: 5; margin-top: auto; }
        .assistant-messages { display: flex; flex-direction: column; gap: 20px; flex: 1; }
        .assistant-message { display: flex; flex-direction: column; gap: 8px; max-width: 100%; }
        .assistant-message-user { align-items: flex-end; }
        .assistant-message-user .assistant-bubble { padding: 8px 14px; border-radius: 16px; background: color-mix(in srgb, var(--primary) 14%, var(--surface)); }
        .assistant-bubble { max-width: 85%; }
        .assistant-attachment { display: inline-flex; align-items: center; gap: 4px; max-width: 220px; border-radius: 999px; padding: 2px 4px 2px 10px; background: var(--muted-surface); font-size: 12px; color: var(--ink); }
        .assistant-attachment-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .assistant-attachment button { border: 0; background: transparent; color: var(--muted); cursor: pointer; padding: 2px; line-height: 1; }
        .assistant-draft { overflow-x: auto; }
        .assistant-card { width: 100%; }
        .assistant-card .assistant-card-title { font-size: 16px; font-weight: 700; }
        .assistant-divider { width: 100%; margin: 18px 0; border: 0; border-top: 1px solid var(--line); }
        .assistant-form-rows { display: grid; gap: 6px; margin-top: 12px; }
        .assistant-form-row { display: flex; align-items: center; gap: 8px; }
        .assistant-form-label { flex: none; width: 96px; font-size: 13px; }
      `}</style>
    </div>
  );
}
