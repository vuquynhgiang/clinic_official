import { describe, expect, it, vi } from "vitest";
import { FallbackOcrEngine, OcrAllEnginesFailedError } from "@/server/inventory/ocr/fallback-ocr-engine";
import { buildEngineChain, OcrConfigurationError, resolveOcrEngine } from "@/server/inventory/ocr/ocr-receipt-service";
import type { OcrEngine, OcrInvoice } from "@/server/inventory/ocr/ocr-schema";
import { OllamaError } from "@/server/inventory/ocr/ollama-ocr-engine";

const invoice = (name: string): OcrInvoice => ({ providerName: null, invoiceDate: null, subtotal: 0, voucherAmount: 0, products: [{ rawProductName: name, unitPrice: 1, discountedPrice: 1, orderedQuantity: 1, deliveredQuantity: 1, totalAmount: 1, lots: [], reviewReasons: [] }] });
const input = { image: Buffer.from("x"), contentType: "image/png" };
const ok = (name: string): OcrEngine => ({ name, extract: vi.fn().mockResolvedValue(invoice(name)) });
const failing = (name: string, error: unknown): OcrEngine => ({ name, extract: vi.fn().mockRejectedValue(error) });
const geminiQuota = Object.assign(new Error("quota"), { name: "GoogleGenerativeAIFetchError", status: 429 });

describe("FallbackOcrEngine", () => {
  it("dùng engine đầu tiên khi chạy được và không gọi engine sau", async () => {
    const second = ok("qwen");
    const result = await new FallbackOcrEngine([ok("gemini"), second]).extractDetailed(input);
    expect(result).toMatchObject({ engine: "gemini", fallbacks: [] });
    expect(second.extract).not.toHaveBeenCalled();
  });

  it("chuyển sang engine kế tiếp và ghi lại lý do khi engine đầu hết hạn mức", async () => {
    const result = await new FallbackOcrEngine([failing("gemini", geminiQuota), ok("qwen")]).extractDetailed(input);
    expect(result.engine).toBe("qwen");
    expect(result.fallbacks).toEqual([{ engine: "gemini", reason: "Gemini đã hết hạn mức (theo phút hoặc theo ngày)" }]);
    expect(result.invoice.products[0].rawProductName).toBe("qwen");
  });

  it("chuyển engine cả khi lỗi không xác định (vd JSON hỏng)", async () => {
    const result = await new FallbackOcrEngine([failing("gemini", new SyntaxError("bad json")), ok("qwen")]).extractDetailed(input);
    expect(result.fallbacks[0].reason).toBe("kết quả trả về không đúng định dạng");
  });

  it("ném OcrAllEnginesFailedError kèm lý do từng engine khi tất cả đều lỗi", async () => {
    const engine = new FallbackOcrEngine([failing("gemini", geminiQuota), failing("qwen", new OllamaError("down", null))]);
    const error = await engine.extractDetailed(input).catch((caught) => caught);
    expect(error).toBeInstanceOf(OcrAllEnginesFailedError);
    expect((error as OcrAllEnginesFailedError).attempts.map((attempt) => attempt.engine)).toEqual(["gemini", "qwen"]);
    expect((error as OcrAllEnginesFailedError).attempts[1].reason).toContain("không kết nối được máy chủ Ollama");
  });
});

describe("buildEngineChain", () => {
  const env = { GEMINI_API_KEY: "g", OLLAMA_URL: "http://192.168.1.2:11434", OLLAMA_MODEL: "qwen3:8b" };

  it("auto: Gemini model nhanh trước, qwen nội bộ làm dự phòng", () => {
    expect(buildEngineChain("auto", env).map((engine) => engine.name)).toEqual(["gemini (gemini-flash-lite-latest)", "ollama (qwen3:8b)"]);
  });

  it("accurate (đọc lại): Gemini model mạnh hơn, vẫn dự phòng qwen", () => {
    expect(buildEngineChain("accurate", env).map((engine) => engine.name)).toEqual(["gemini (gemini-flash-latest)", "ollama (qwen3:8b)"]);
    expect(buildEngineChain("accurate", { ...env, GEMINI_RETRY_MODEL: "gemini-x" })[0].name).toBe("gemini (gemini-x)");
  });

  it("internal: chỉ qwen nội bộ", () => {
    expect(buildEngineChain("internal", env).map((engine) => engine.name)).toEqual(["ollama (qwen3:8b)"]);
  });

  it("không cấu hình OLLAMA_URL thì không thêm qwen vào dự phòng", () => {
    expect(buildEngineChain("auto", { GEMINI_API_KEY: "g" }).map((engine) => engine.name)).toEqual(["gemini (gemini-flash-lite-latest)"]);
  });

  it("OCR_PROVIDER=ollama ép chỉ dùng qwen", () => {
    expect(buildEngineChain("auto", { ...env, OCR_PROVIDER: "ollama" }).map((engine) => engine.name)).toEqual(["ollama (qwen3:8b)"]);
  });

  it("chỉ có OpenAI thì dùng OpenAI (tên biến OPEN_API_KEY cũng được nhận)", () => {
    expect(buildEngineChain("auto", { OPEN_API_KEY: "k" }).map((engine) => engine.name)).toEqual(["openai (gpt-4o-mini)"]);
  });

  it("không có cấu hình nào thì báo lỗi cấu hình", () => {
    expect(() => resolveOcrEngine("auto", {})).toThrow(OcrConfigurationError);
  });
});
