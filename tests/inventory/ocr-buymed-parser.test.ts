import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { parseBuymedTable } from "@/server/inventory/ocr/buymed-table-parser";
import { FULL_IMAGE_FALLBACK_RATIO, HybridOcrEngine, planStrips } from "@/server/inventory/ocr/hybrid-ocr-engine";
import type { OcrEngine, OcrInvoice, OcrProduct } from "@/server/inventory/ocr/ocr-schema";
import type { OcrWord } from "@/server/inventory/ocr/ocr-words";
import { TesseractOcrEngine } from "@/server/inventory/ocr/tesseract-ocr-engine";
import fixture from "../fixtures/ocr/buymed-sample-words.json";

/** Dữ liệu đọc bằng mắt từ ảnh phiếu giao Buymed mẫu: từ khóa tên → [đơn giá, giá sau CK, đặt, giao, thành tiền]. */
const truth: Record<string, [number, number, number, number, number]> = {
  Fluzinstad: [135200, 125200, 3, 3, 405600],
  Klamentin: [107500, 106120, 5, 5, 537500],
  Medrol: [33900, 33467, 3, 3, 101700],
  Methylprednisolone: [78100, 77090, 10, 10, 781000],
  Phosphalugel: [119952, 118432, 5, 5, 599760],
  Glucose: [78000, 77000, 10, 7, 546000],
};

function numbers(product: OcrProduct) {
  return [product.unitPrice, product.discountedPrice, product.orderedQuantity, product.deliveredQuantity, product.totalAmount];
}

/** Tính chất quan trọng nhất: OCR cục bộ có thể đọc sai, nhưng dòng sai số liệu thì phải bị cờ để chuyển LLM/người dùng kiểm tra. */
function expectNoSilentNumericErrors(products: OcrProduct[], reasons: string[][]) {
  products.forEach((product, index) => {
    const key = Object.keys(truth).find((keyword) => product.rawProductName.includes(keyword));
    if (!key) return;
    const wrong = numbers(product).some((value, position) => value !== truth[key][position]);
    if (wrong) expect(reasons[index].length, `${key} sai số liệu nhưng không bị cờ`).toBeGreaterThan(0);
  });
}

describe("parseBuymedTable trên kết quả Tesseract của ảnh Buymed thật", () => {
  const result = parseBuymedTable(fixture as OcrWord[]);

  it("nhận ra bố cục từ dữ liệu thân bảng dù không đọc được tiêu đề cột", () => {
    expect(result).not.toBeNull();
    expect(result!.invoice.products.length).toBeGreaterThanOrEqual(12);
  });

  it("đọc đúng và không cờ các dòng sạch (Klamentin, Medrol)", () => {
    const products = result!.invoice.products;
    const klamentin = products.findIndex((product) => product.rawProductName.includes("Klamentin"));
    expect(numbers(products[klamentin])).toEqual(truth.Klamentin);
    expect(products[klamentin].lots[0]).toMatchObject({ lotNumber: "070126", expiryRaw: "040128" });
    expect(result!.blocks[klamentin].reasons).toEqual([]);
    const medrol = products.findIndex((product) => product.rawProductName.includes("Medrol"));
    expect(numbers(products[medrol])).toEqual(truth.Medrol);
    expect(products[medrol].lots[0]).toMatchObject({ lotNumber: "MJ0682", expiryRaw: "040428" });
  });

  it("dòng đọc sai thành tiền (781,000 → 761,000) bị cờ AMOUNT_MISMATCH", () => {
    const index = result!.invoice.products.findIndex((product) => product.rawProductName.includes("Methylprednisolone"));
    expect(result!.blocks[index].reasons).toContain("AMOUNT_MISMATCH");
  });

  it("không có dòng sai số liệu nào mà không bị cờ", () => {
    expectNoSilentNumericErrors(result!.invoice.products, result!.blocks.map((block) => block.reasons));
  });

  it("đọc Tạm tính và Voucher giảm giá ở chân hóa đơn (kể cả số bị tách thành hai token)", () => {
    expect(result!.invoice.subtotal).toBe(14041260);
    expect(result!.invoice.voucherAmount).toBe(262400);
  });

  it("trả null khi không giống mẫu (ít số tiền)", () => {
    expect(parseBuymedTable((fixture as OcrWord[]).filter((word) => !/\d/.test(word.text)))).toBeNull();
  });
});

const samplePath = process.env.OCR_SAMPLE_IMAGE;
describe.skipIf(!samplePath)("pipeline Tesseract đầu-cuối trên ảnh chụp gốc (đặt OCR_SAMPLE_IMAGE=đường dẫn ảnh Buymed)", () => {
  it("tự cắt giấy, đọc bảng và không sai số liệu mà không báo", async () => {
    const analysis = await new TesseractOcrEngine().analyze({ image: readFileSync(samplePath!), contentType: "image/png" });
    expect(analysis.parsed.invoice.products.length).toBeGreaterThanOrEqual(10);
    expectNoSilentNumericErrors(analysis.parsed.invoice.products, analysis.parsed.blocks.map((block) => block.reasons));
  }, 120_000);
});

describe("planStrips", () => {
  it("gộp các vùng chồng nhau và kẹp trong chiều cao ảnh", () => {
    const block = (yTop: number, yBottom: number) => ({ productIndex: 0, yTop, yBottom, reasons: ["AMOUNT_MISMATCH" as const] });
    const plan = planStrips([block(100, 150), block(170, 220), block(900, 990)], 10, 60, 1000);
    expect(plan.strips).toEqual([{ top: 60, height: 200 }, { top: 860, height: 140 }]);
    expect(plan.header).toEqual({ top: 10, height: 50 });
  });
});

describe("HybridOcrEngine", () => {
  const product = (name: string): OcrProduct => ({ rawProductName: name, unitPrice: 100, discountedPrice: 90, orderedQuantity: 1, deliveredQuantity: 1, totalAmount: 100, lots: [], reviewReasons: [] });
  const invoice = (names: string[]): OcrInvoice => ({ providerName: "Buymed", invoiceDate: null, subtotal: 0, voucherAmount: 0, products: names.map(product) });

  async function setup(blocksReasons: string[][], llmNames: string[] | "full") {
    const prepared = await sharp({ create: { width: 200, height: 1000, channels: 3, background: "#fff" } }).png().toBuffer();
    const names = blocksReasons.map((_, index) => `local-${index}`);
    const blocks = blocksReasons.map((reasons, index) => ({ productIndex: index, yTop: 100 + index * 200, yBottom: 150 + index * 200, reasons }));
    const local = { analyze: vi.fn().mockResolvedValue({ parsed: { invoice: invoice(names), blocks, headerTop: 0, headerBottom: 50 }, prepared }) } as unknown as TesseractOcrEngine;
    const fallback = { name: "llm", extract: vi.fn().mockImplementation(async () => invoice(llmNames === "full" ? ["llm-0", "llm-1", "llm-2", "llm-3"] : llmNames)) } satisfies OcrEngine;
    return { engine: new HybridOcrEngine(local, fallback), fallback, names };
  }
  const input = { image: Buffer.from("x"), contentType: "image/png" };

  it("không gọi LLM khi mọi dòng đã qua kiểm chứng", async () => {
    const { engine, fallback } = await setup([[], [], []], []);
    const result = await engine.extract(input);
    expect(fallback.extract).not.toHaveBeenCalled();
    expect(result.products.map((p) => p.rawProductName)).toEqual(["local-0", "local-1", "local-2"]);
  });

  it("chỉ gửi vùng ảnh của dòng bị cờ và thay đúng dòng đó", async () => {
    const { engine, fallback } = await setup([[], ["AMOUNT_MISMATCH"], [], [], [], []], ["llm-fixed"]);
    const result = await engine.extract(input);
    expect(fallback.extract).toHaveBeenCalledTimes(1);
    expect(result.products.map((p) => p.rawProductName)).toEqual(["local-0", "llm-fixed", "local-2", "local-3", "local-4", "local-5"]);
  });

  it("quá nửa số dòng bị cờ thì gửi cả ảnh gốc", async () => {
    expect(FULL_IMAGE_FALLBACK_RATIO).toBe(0.5);
    const { engine, fallback } = await setup([["A"], ["A"], ["A"], []], "full");
    const result = await engine.extract(input);
    expect(fallback.extract).toHaveBeenCalledWith(input);
    expect(result.products[0].rawProductName).toBe("llm-0");
  });

  it("LLM trả số dòng lệch số vùng gửi đi thì quay về gửi cả ảnh gốc", async () => {
    const { engine, fallback } = await setup([[], ["A"], [], [], [], []], ["x", "y"]);
    await engine.extract(input);
    expect(fallback.extract).toHaveBeenCalledTimes(2);
    expect(fallback.extract).toHaveBeenLastCalledWith(input);
  });

  it("không cấu hình LLM thì giữ kết quả cục bộ kèm cờ kiểm tra", async () => {
    const { engine } = await setup([[], ["AMOUNT_MISMATCH"]], []);
    const local = new HybridOcrEngine((engine as unknown as { local: TesseractOcrEngine }).local, null);
    const result = await local.extract(input);
    expect(result.products[1].reviewReasons).toEqual(["AMOUNT_MISMATCH"]);
  });
});
