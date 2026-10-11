import { GoogleGenerativeAI } from "@google/generative-ai";
import { OCR_INVOICE_PROMPT } from "./ocr-prompt";
import { parseInvoiceJson, type OcrEngine, type OcrEngineInput, type OcrInvoice } from "./ocr-schema";

export const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";

/** Trích xuất hóa đơn bằng Gemini (có gói miễn phí). Cùng prompt và schema với engine OpenAI. */
export class GeminiOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(
    private readonly apiKey: string,
    private readonly model = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    private readonly timeoutMs = 90_000,
  ) {
    this.name = `gemini (${model})`;
  }

  async extract({ image, contentType }: OcrEngineInput): Promise<OcrInvoice> {
    const model = new GoogleGenerativeAI(this.apiKey).getGenerativeModel({ model: this.model, generationConfig: { responseMimeType: "application/json", temperature: 0 } }, { timeout: this.timeoutMs });
    const result = await model.generateContent([{ inlineData: { mimeType: contentType, data: image.toString("base64") } }, OCR_INVOICE_PROMPT]);
    return parseInvoiceJson(result.response.text());
  }
}
