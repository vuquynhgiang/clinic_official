import { OCR_INVOICE_PROMPT } from "./ocr-prompt";
import { parseInvoiceJson, type OcrEngine, type OcrEngineInput, type OcrInvoice } from "./ocr-schema";
import type { TesseractOcrEngine } from "./tesseract-ocr-engine";

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_OLLAMA_MODEL = "qwen3:8b";
// Máy chỉ có CPU sinh vài token/giây nên một hóa đơn có thể mất nhiều phút.
const REQUEST_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 15 * 60 * 1000;

export class OllamaError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = "OllamaError";
  }
}

/** JSON Schema cho structured output của Ollama, khớp ocrInvoiceSchema. */
const INVOICE_FORMAT = {
  type: "object",
  properties: {
    providerName: { type: ["string", "null"] },
    invoiceDate: { type: ["string", "null"] },
    subtotal: { type: "integer" },
    voucherAmount: { type: "integer" },
    products: {
      type: "array",
      items: {
        type: "object",
        properties: {
          rawProductName: { type: "string" }, unitPrice: { type: "integer" }, discountedPrice: { type: "integer" },
          orderedQuantity: { type: "integer" }, deliveredQuantity: { type: "integer" }, totalAmount: { type: "integer" },
          lots: { type: "array", items: { type: "object", properties: { lotNumber: { type: "string" }, expiryRaw: { type: "string" }, quantity: { type: "integer" } }, required: ["lotNumber", "expiryRaw", "quantity"] } },
        },
        required: ["rawProductName", "unitPrice", "discountedPrice", "orderedQuantity", "deliveredQuantity", "totalAmount", "lots"],
      },
    },
  },
  required: ["providerName", "invoiceDate", "subtotal", "voucherAmount", "products"],
} as const;

const TEXT_PROMPT_PREFIX = `Dữ liệu dưới đây là văn bản OCR của một phiếu giao hàng/hóa đơn nhập thuốc, mỗi dòng là một hàng của trang, các cột cách nhau bằng " | ". Văn bản có thể lẫn lỗi OCR, ký tự rác và dòng bị gạch tay; hãy suy luận từ vị trí cột và quan hệ giữa các số (đơn giá × đã giao = thành tiền).\n\n`;

/**
 * LLM chạy trên máy/mạng nội bộ qua Ollama. Model có khả năng `vision` thì nhận ảnh; model chỉ xử lý văn bản
 * (như qwen3) thì nhận văn bản do Tesseract đọc ra kèm bố cục cột.
 */
export class OllamaOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(
    private readonly tesseract: TesseractOcrEngine,
    private readonly baseUrl = process.env.OLLAMA_URL || DEFAULT_OLLAMA_URL,
    private readonly model = process.env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL,
  ) {
    this.name = `ollama (${model})`;
  }

  private async call(path: string, body: unknown): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl.replace(/\/$/, "")}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      throw new OllamaError(`Không kết nối được Ollama tại ${this.baseUrl}: ${(error as Error).message}`, null);
    }
    if (!response.ok) throw new OllamaError(`Ollama trả lỗi ${response.status}: ${(await response.text()).slice(0, 200)}`, response.status);
    return await response.json() as Record<string, unknown>;
  }

  private async hasVision(): Promise<boolean> {
    const info = await this.call("/api/show", { model: this.model });
    return Array.isArray(info.capabilities) && info.capabilities.includes("vision");
  }

  /**
   * Gọi /api/chat dạng stream: Node (undici) ngắt kết nối sau 5 phút nếu không nhận được header, mà model chạy bằng
   * CPU có thể mất lâu hơn mới trả lời. Stream giúp dữ liệu về dần và ghép lại phần nội dung.
   */
  private async chatStream(body: unknown): Promise<string> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      throw new OllamaError(`Không kết nối được Ollama tại ${this.baseUrl}: ${(error as Error).message}`, null);
    }
    if (!response.ok || !response.body) throw new OllamaError(`Ollama trả lỗi ${response.status}: ${(await response.text()).slice(0, 200)}`, response.status);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    const consume = (line: string) => {
      if (!line.trim()) return;
      const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string };
      if (chunk.error) throw new OllamaError(`Ollama báo lỗi: ${chunk.error}`, 500);
      content += chunk.message?.content ?? "";
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(consume);
      }
      consume(buffer);
    } catch (error) {
      if (error instanceof OllamaError) throw error;
      throw new OllamaError(`Mất kết nối với Ollama giữa chừng: ${(error as Error).message}`, null);
    }
    return content;
  }

  async extract(input: OcrEngineInput): Promise<OcrInvoice> {
    const vision = await this.hasVision();
    const message = vision
      ? { role: "user", content: OCR_INVOICE_PROMPT, images: [input.image.toString("base64")] }
      : { role: "user", content: `${TEXT_PROMPT_PREFIX}${OCR_INVOICE_PROMPT}\n\n--- VĂN BẢN OCR ---\n${await this.tesseract.readLayoutText(input)}` };
    const content = await this.chatStream({
      model: this.model, stream: true, think: false, format: INVOICE_FORMAT, messages: [message],
      // num_ctx lớn để không cắt mất phần cuối văn bản hóa đơn; temperature 0 cho kết quả ổn định.
      options: { temperature: 0, num_ctx: 8192 },
    });
    return parseInvoiceJson(content);
  }
}
