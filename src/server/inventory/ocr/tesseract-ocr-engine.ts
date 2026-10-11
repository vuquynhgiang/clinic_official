import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { parseBuymedTable, reconstructRows, type BuymedParseResult } from "./buymed-table-parser";
import { cropToPaper } from "./paper-crop";
import type { OcrEngine, OcrEngineInput, OcrInvoice } from "./ocr-schema";
import type { OcrWord } from "./ocr-words";

const UPSCALE_WIDTH = 2200;

export class OcrLayoutNotRecognizedError extends Error {}

export type LocalOcrAnalysis = { parsed: BuymedParseResult; prepared: Buffer };

let workerPromise: Promise<Worker> | null = null;

/** Một worker dùng lại giữa các request; dữ liệu ngôn ngữ `vie` tải về lần đầu rồi cache trong thư mục tạm. */
async function getWorker(): Promise<Worker> {
  workerPromise ??= createWorker("vie", undefined, { cachePath: path.join(os.tmpdir(), "thclinic-tessdata") }).then(async (worker) => {
    await worker.setParameters({ tessedit_pageseg_mode: "6" as never });
    return worker;
  }).catch((error) => { workerPromise = null; throw error; });
  return workerPromise;
}

export async function prepareForOcr(image: Buffer): Promise<Buffer> {
  const paper = await cropToPaper(image);
  return sharp(paper).resize({ width: UPSCALE_WIDTH, withoutEnlargement: false }).grayscale().normalize().sharpen().png().toBuffer();
}

async function recognizeWords(prepared: Buffer): Promise<OcrWord[]> {
  const worker = await getWorker();
  const { data } = await worker.recognize(prepared, {}, { blocks: true, symbols: true } as Parameters<Worker["recognize"]>[2]);
  return (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words.map((word): OcrWord => ({
    text: word.text, x0: word.bbox.x0, y0: word.bbox.y0, x1: word.bbox.x1, y1: word.bbox.y1,
    symbols: (word.symbols ?? []).map((symbol) => ({ char: symbol.text, x0: symbol.bbox.x0, x1: symbol.bbox.x1 })),
  })))));
}

/** OCR cục bộ bằng Tesseract + parser theo template. Không gọi dịch vụ ngoài, không tốn token. */
export class TesseractOcrEngine implements OcrEngine {
  readonly name = "tesseract";

  /** Văn bản OCR có bố cục (mỗi dòng một hàng, các cột cách nhau bằng " | ") cho LLM không đọc được ảnh. */
  async readLayoutText({ image }: OcrEngineInput): Promise<string> {
    const words = await recognizeWords(await prepareForOcr(image));
    return reconstructRows(words).map((row) => {
      const height = Math.max(...row.map((word) => word.y1 - word.y0), 10);
      return row.reduce((line, word, index) => index === 0 ? word.text : `${line}${word.x0 - row[index - 1].x1 > height * 2 ? " | " : " "}${word.text}`, "");
    }).join("\n");
  }

  async analyze({ image }: OcrEngineInput): Promise<LocalOcrAnalysis> {
    const prepared = await prepareForOcr(image);
    const parsed = parseBuymedTable(await recognizeWords(prepared));
    if (!parsed) throw new OcrLayoutNotRecognizedError("Không nhận dạng được bố cục hóa đơn (hiện hỗ trợ mẫu Buymed).");
    return { parsed, prepared };
  }

  async extract(input: OcrEngineInput): Promise<OcrInvoice> {
    const { parsed } = await this.analyze(input);
    return { ...parsed.invoice, products: parsed.invoice.products.map((product, index) => ({ ...product, reviewReasons: parsed.blocks[index].reasons })) };
  }
}
