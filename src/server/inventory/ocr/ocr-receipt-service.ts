import type { PrismaClient } from "@/generated/prisma/client";
import { matchMedicine, type MedicineMatch } from "./medicine-matcher";
import { FallbackOcrEngine, type OcrFallbackNote } from "./fallback-ocr-engine";
import { GeminiOcrEngine } from "./gemini-ocr-engine";
import { HybridOcrEngine } from "./hybrid-ocr-engine";
import { OllamaOcrEngine } from "./ollama-ocr-engine";
import { OpenAiOcrEngine } from "./openai-ocr-engine";
import { TesseractOcrEngine } from "./tesseract-ocr-engine";
import { clinicToday } from "@/shared/clinic-date";
import { flattenInvoice, type OcrReceiptLine } from "./invoice-flattener";
import type { OcrEngine } from "./ocr-schema";

export class OcrConfigurationError extends Error {}

/**
 * Chiến lược đọc ảnh:
 * - `auto`: Gemini (model nhanh) rồi qwen nội bộ nếu Gemini lỗi.
 * - `accurate`: Gemini (model mạnh, chậm hơn), dùng khi người dùng bấm đọc lại; vẫn dự phòng qwen.
 * - `internal`: chỉ dùng qwen nội bộ (Tesseract + Ollama).
 */
export const OCR_STRATEGIES = ["auto", "accurate", "internal"] as const;
export type OcrStrategy = (typeof OCR_STRATEGIES)[number];

export type OcrProposalLine = OcrReceiptLine & { match: MedicineMatch | null };
export type OcrProposal = {
  engine: string;
  /** Các engine đã thử nhưng lỗi trước khi có kết quả (rỗng nếu engine ưu tiên chạy được). */
  fallbacks: OcrFallbackNote[];
  strategy: OcrStrategy;
  providerName: string | null;
  invoiceDate: string | null;
  subtotal: number;
  voucherAmount: number;
  lines: OcrProposalLine[];
};

export const DEFAULT_GEMINI_RETRY_MODEL = "gemini-flash-latest";

type Env = Record<string, string | undefined>;

/**
 * Danh sách engine theo thứ tự ưu tiên. OCR_PROVIDER (tùy chọn) ép engine chính: gemini | openai | ollama.
 * Qwen nội bộ chỉ được thêm khi đã cấu hình OLLAMA_URL (hoặc được chọn rõ ràng).
 */
export function buildEngineChain(strategy: OcrStrategy, env: Env = process.env): OcrEngine[] {
  const geminiKey = env.GEMINI_API_KEY;
  // OPENAI_API_KEY là tên chuẩn của OpenAI SDK; OPEN_API_KEY là tên đang dùng trong .env của dự án.
  const openAiKey = env.OPENAI_API_KEY || env.OPEN_API_KEY;
  const ollamaConfigured = Boolean(env.OLLAMA_URL);
  const provider = env.OCR_PROVIDER || (geminiKey ? "gemini" : openAiKey ? "openai" : ollamaConfigured ? "ollama" : null);
  const engines: OcrEngine[] = [];
  if (strategy !== "internal") {
    if (provider === "gemini" && geminiKey) {
      const model = strategy === "accurate" ? env.GEMINI_RETRY_MODEL || DEFAULT_GEMINI_RETRY_MODEL : env.GEMINI_MODEL || undefined;
      engines.push(new GeminiOcrEngine(geminiKey, model, strategy === "accurate" ? 240_000 : 90_000));
    }
    if (provider === "openai" && openAiKey) engines.push(new OpenAiOcrEngine(openAiKey));
  }
  const wantsOllama = strategy === "internal" || provider === "ollama" || ollamaConfigured;
  if (wantsOllama) engines.push(new OllamaOcrEngine(new TesseractOcrEngine()));
  return engines;
}

/** OCR_MODE: `llm` (mặc định, chuỗi LLM), `local` (Tesseract + parser, không tốn token), `hybrid` (cục bộ trước, LLM cho dòng nghi ngờ). */
export function resolveOcrEngine(strategy: OcrStrategy = "auto", env: Env = process.env): OcrEngine {
  const mode = env.OCR_MODE ?? "llm";
  if (mode === "local") return new HybridOcrEngine(new TesseractOcrEngine(), null);
  const chain = buildEngineChain(strategy, env);
  if (chain.length === 0) throw new OcrConfigurationError("Chưa cấu hình GEMINI_API_KEY, OPENAI_API_KEY hoặc OLLAMA_URL cho OCR.");
  const llm = new FallbackOcrEngine(chain);
  return mode === "hybrid" ? new HybridOcrEngine(new TesseractOcrEngine(), llm) : llm;
}

/** Chỉ đề xuất: không ghi bất kỳ record nào vào DB. */
export async function buildOcrProposal(db: PrismaClient, engine: OcrEngine, image: Buffer, contentType: string, strategy: OcrStrategy = "auto"): Promise<OcrProposal> {
  const run = async () => {
    if (engine instanceof FallbackOcrEngine) return engine.extractDetailed({ image, contentType });
    return { invoice: await engine.extract({ image, contentType }), engine: engine.name, fallbacks: [] as OcrFallbackNote[] };
  };
  const [result, medicines] = await Promise.all([run(), db.medicine.findMany({ where: { active: true }, select: { id: true, name: true } })]);
  const { invoice } = result;
  return {
    engine: result.engine,
    fallbacks: result.fallbacks,
    strategy,
    providerName: invoice.providerName,
    invoiceDate: invoice.invoiceDate,
    subtotal: invoice.subtotal,
    voucherAmount: invoice.voucherAmount,
    lines: flattenInvoice(invoice, clinicToday()).map((line) => ({ ...line, match: matchMedicine(line.rawProductName, medicines) })),
  };
}
