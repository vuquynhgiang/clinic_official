import OpenAI from "openai";
import { OCR_INVOICE_PROMPT } from "./ocr-prompt";
import { parseInvoiceJson, type OcrEngine, type OcrEngineInput, type OcrInvoice } from "./ocr-schema";

export class OpenAiOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(private readonly apiKey: string, private readonly model = process.env.OCR_OPENAI_MODEL || "gpt-4o-mini") {
    this.name = `openai (${model})`;
  }

  async extract({ image, contentType }: OcrEngineInput): Promise<OcrInvoice> {
    const client = new OpenAI({ apiKey: this.apiKey });
    const result = await client.chat.completions.create({
      model: this.model,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: [
        { type: "text", text: OCR_INVOICE_PROMPT },
        { type: "image_url", image_url: { url: `data:${contentType};base64,${image.toString("base64")}`, detail: "high" } },
      ] }],
    });
    return parseInvoiceJson(result.choices[0]?.message?.content ?? "{}");
  }
}
