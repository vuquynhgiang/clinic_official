import sharp from "sharp";
import type { ProductBlock } from "./buymed-table-parser";
import { OcrLayoutNotRecognizedError, type TesseractOcrEngine } from "./tesseract-ocr-engine";
import type { OcrEngine, OcrEngineInput, OcrInvoice } from "./ocr-schema";

/** Quá nửa số sản phẩm cần kiểm tra thì gửi cả ảnh một lần, rẻ và đơn giản hơn ghép nhiều vùng nhỏ. */
export const FULL_IMAGE_FALLBACK_RATIO = 0.5;
const STRIP_PADDING = 40;

export type StripPlan = { top: number; height: number };

/** Các vùng ảnh cần gửi LLM: dòng tiêu đề cột + từng sản phẩm bị nghi ngờ (gộp vùng chồng nhau). */
export function planStrips(blocks: ProductBlock[], headerTop: number, headerBottom: number, imageHeight: number): { header: StripPlan; strips: StripPlan[] } {
  const clamp = (value: number) => Math.min(imageHeight, Math.max(0, Math.round(value)));
  const strips: StripPlan[] = [];
  for (const block of blocks) {
    const top = clamp(block.yTop - STRIP_PADDING);
    const bottom = clamp(block.yBottom + STRIP_PADDING);
    const last = strips[strips.length - 1];
    if (last && top <= last.top + last.height) last.height = Math.max(last.height, bottom - last.top);
    else strips.push({ top, height: bottom - top });
  }
  const headerTopClamped = clamp(headerTop);
  return { header: { top: headerTopClamped, height: Math.max(1, clamp(headerBottom) - headerTopClamped) }, strips };
}

async function stitch(prepared: Buffer, plan: { header: StripPlan; strips: StripPlan[] }): Promise<Buffer> {
  const meta = await sharp(prepared).metadata();
  const width = meta.width ?? 0;
  const parts = [plan.header, ...plan.strips];
  const pieces = await Promise.all(parts.map(async (part) => ({ part, buffer: await sharp(prepared).extract({ left: 0, top: part.top, width, height: part.height }).png().toBuffer() })));
  let offset = 0;
  const composite = pieces.map(({ part, buffer }) => { const item = { input: buffer, left: 0, top: offset }; offset += part.height; return item; });
  return sharp({ create: { width, height: offset, channels: 3, background: "#ffffff" } }).composite(composite).png().toBuffer();
}

/**
 * Chạy OCR cục bộ trước; chỉ gọi LLM cho các sản phẩm không qua kiểm chứng chéo (hoặc cả ảnh khi layout lạ / quá nhiều dòng lỗi).
 * Không có `fallback` (chưa cấu hình LLM) thì trả kết quả cục bộ kèm cờ cần kiểm tra để người dùng tự sửa.
 */
export class HybridOcrEngine implements OcrEngine {
  readonly name: string;

  constructor(private readonly local: TesseractOcrEngine, private readonly fallback: OcrEngine | null) {
    this.name = fallback ? "tesseract+llm" : "tesseract";
  }

  async extract(input: OcrEngineInput): Promise<OcrInvoice> {
    let analysis;
    try { analysis = await this.local.analyze(input); }
    catch (error) {
      if (error instanceof OcrLayoutNotRecognizedError && this.fallback) return this.fallback.extract(input);
      throw error;
    }
    const { parsed, prepared } = analysis;
    const invoice: OcrInvoice = { ...parsed.invoice, products: parsed.invoice.products.map((product, index) => ({ ...product, reviewReasons: parsed.blocks[index].reasons })) };
    const flagged = parsed.blocks.filter((block) => block.reasons.length > 0);
    if (flagged.length === 0 || !this.fallback) return invoice;

    if (flagged.length / parsed.blocks.length > FULL_IMAGE_FALLBACK_RATIO) return this.fallback.extract(input);
    const meta = await sharp(prepared).metadata();
    const plan = planStrips(flagged, parsed.headerTop, parsed.headerBottom, meta.height ?? 0);
    const repaired = await this.fallback.extract({ image: await stitch(prepared, plan), contentType: "image/png" });
    // Các vùng liền kề được gộp nên số sản phẩm LLM trả về phải khớp số sản phẩm bị cờ; lệch thì không thể ghép chắc chắn.
    if (repaired.products.length !== flagged.length) return this.fallback.extract(input);
    const replacement = new Map(flagged.map((block, index) => [block.productIndex, repaired.products[index]]));
    return { ...invoice, products: invoice.products.map((product, index) => replacement.get(index) ?? product) };
  }
}
