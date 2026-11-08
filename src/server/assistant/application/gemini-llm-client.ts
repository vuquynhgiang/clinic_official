import { GoogleGenerativeAI, type Content, type FunctionDeclaration, type Part } from "@google/generative-ai";
import { LlmConfigurationError, type LlmClient, type LlmMessage, type LlmToolCall, type LlmToolSpec, type LlmTurn } from "./llm-client";

export const DEFAULT_ASSISTANT_GEMINI_MODEL = "gemini-flash-lite-latest";

function toContents(messages: LlmMessage[]): Content[] {
  return messages.map((message): Content => {
    if (message.role === "user") return { role: "user", parts: [{ text: message.text }] };
    if (message.role === "assistant") {
      const parts: Part[] = [];
      if (message.text) parts.push({ text: message.text });
      for (const call of message.toolCalls ?? []) parts.push((call.raw as Part | undefined) ?? { functionCall: { name: call.name, args: call.args } });
      return { role: "model", parts };
    }
    return { role: "user", parts: message.results.map((item): Part => ({ functionResponse: { name: item.name, response: { result: item.result } } })) };
  });
}

function toDeclarations(tools: LlmToolSpec[]): FunctionDeclaration[] {
  // Gemini từ chối schema object rỗng, nên tool không có tham số thì bỏ hẳn `parameters`.
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(Object.keys(tool.parameters.properties).length > 0 ? { parameters: tool.parameters as unknown as FunctionDeclaration["parameters"] } : {}),
  }));
}

export class GeminiLlmClient implements LlmClient {
  readonly name: string;

  constructor(private readonly apiKey: string, private readonly model = DEFAULT_ASSISTANT_GEMINI_MODEL, private readonly timeoutMs = 60_000) {
    if (!apiKey) throw new LlmConfigurationError("Thiếu GEMINI_API_KEY.");
    this.name = `gemini (${model})`;
  }

  async generate({ system, messages, tools, signal }: Parameters<LlmClient["generate"]>[0]): Promise<LlmTurn> {
    const model = new GoogleGenerativeAI(this.apiKey).getGenerativeModel(
      { model: this.model, systemInstruction: system, tools: tools.length > 0 ? [{ functionDeclarations: toDeclarations(tools) }] : undefined, generationConfig: { temperature: 0.2 } },
      { timeout: this.timeoutMs },
    );
    const request = { contents: toContents(messages) };
    let result;
    try {
      result = await model.generateContent(request, { signal });
    } catch (error) {
      // 503 (quá tải tạm thời) và 429 (vượt hạn mức ngắn hạn) thường tự hết sau vài giây: thử lại đúng một lần.
      if (signal?.aborted || !/\[(503|429)\b/.test(error instanceof Error ? error.message : "")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      result = await model.generateContent(request, { signal });
    }
    const response = result.response;
    // Giữ nguyên cả part (kèm thoughtSignature): Gemini từ chối lượt sau nếu lệnh gọi tool bị gửi lại thiếu chữ ký này.
    const toolCalls: LlmToolCall[] = (response.candidates?.[0]?.content?.parts ?? [])
      .filter((part): part is Part & { functionCall: NonNullable<Part["functionCall"]> } => Boolean(part.functionCall))
      .map((part, index) => ({ id: `call_${Date.now()}_${index}`, name: part.functionCall.name, args: (part.functionCall.args ?? {}) as Record<string, unknown>, raw: part }));
    let text = "";
    try { text = response.text(); } catch { /* phản hồi chỉ có function call, không có text */ }
    const usage = response.usageMetadata;
    return { text, toolCalls, usage: usage ? { inputTokens: usage.promptTokenCount ?? 0, outputTokens: usage.candidatesTokenCount ?? 0 } : undefined };
  }
}

export function createAssistantLlmClient(env: Record<string, string | undefined> = process.env): LlmClient {
  const provider = env.LLM_PROVIDER || "gemini";
  if (provider !== "gemini") throw new LlmConfigurationError(`Nhà cung cấp LLM "${provider}" chưa được hỗ trợ.`);
  return new GeminiLlmClient(env.GEMINI_API_KEY ?? "", env.LLM_MODEL || env.GEMINI_MODEL || DEFAULT_ASSISTANT_GEMINI_MODEL);
}
