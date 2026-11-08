export type LlmToolSpec = { name: string; description: string; parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] } };
/** `raw` là phần nội dung gốc của nhà cung cấp, cần phát lại nguyên vẹn ở lượt sau (vd. thought signature của Gemini). */
export type LlmToolCall = { id: string; name: string; args: Record<string, unknown>; raw?: unknown };

export type LlmMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; toolCalls?: LlmToolCall[] }
  | { role: "tool"; results: { id: string; name: string; result: unknown }[] };

export type LlmTurn = { text: string; toolCalls: LlmToolCall[]; usage?: { inputTokens: number; outputTokens: number } };

/** Lớp trừu tượng nhà cung cấp LLM: đổi nhà cung cấp chỉ cần thêm một implementation và đổi cấu hình env. */
export interface LlmClient {
  readonly name: string;
  generate(input: { system: string; messages: LlmMessage[]; tools: LlmToolSpec[]; signal?: AbortSignal }): Promise<LlmTurn>;
}

export class LlmConfigurationError extends Error {}
