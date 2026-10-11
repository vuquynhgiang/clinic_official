import { describeOcrError } from "./ocr-errors";
import type { OcrEngine, OcrEngineInput, OcrInvoice } from "./ocr-schema";

export type OcrFallbackNote = { engine: string; reason: string };
export type OcrDetailedResult = { invoice: OcrInvoice; engine: string; fallbacks: OcrFallbackNote[] };

/** Mọi engine trong chuỗi đều lỗi; `attempts` ghi lại lý do của từng engine. */
export class OcrAllEnginesFailedError extends Error {
  constructor(readonly attempts: OcrFallbackNote[]) {
    super(`Tất cả engine OCR đều lỗi: ${attempts.map((attempt) => `${attempt.engine}: ${attempt.reason}`).join("; ")}`);
    this.name = "OcrAllEnginesFailedError";
  }
}

/**
 * Thử lần lượt các engine theo thứ tự ưu tiên; engine nào lỗi (hết hạn mức, quá tải, mất kết nối, trả sai định dạng…)
 * thì chuyển sang engine kế tiếp và ghi lại lý do để báo cho người dùng.
 */
export class FallbackOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(private readonly engines: OcrEngine[]) {
    this.name = engines.map((engine) => engine.name).join(" → ");
  }

  async extractDetailed(input: OcrEngineInput): Promise<OcrDetailedResult> {
    const fallbacks: OcrFallbackNote[] = [];
    for (const engine of this.engines) {
      try {
        return { invoice: await engine.extract(input), engine: engine.name, fallbacks };
      } catch (error) {
        const reason = describeOcrError(error) ?? `lỗi không xác định (${(error as Error)?.message?.slice(0, 120) ?? "không rõ"})`;
        console.error("inventory_receipt_ocr_engine_failed", { engine: engine.name, reason });
        fallbacks.push({ engine: engine.name, reason });
      }
    }
    throw new OcrAllEnginesFailedError(fallbacks);
  }

  async extract(input: OcrEngineInput): Promise<OcrInvoice> {
    return (await this.extractDetailed(input)).invoice;
  }
}
