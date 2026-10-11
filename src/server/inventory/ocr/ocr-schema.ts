import { z } from "zod";

const money = z.number().int().min(0).max(2_147_483_647).catch(0);
const text = (max: number) => z.string().trim().max(max).catch("");

/** Một lô con nằm dưới dòng sản phẩm (hóa đơn dạng cha–con như Buymed). */
export const ocrLotSchema = z.object({
  lotNumber: text(100),
  /** Nguyên văn như in trên hóa đơn (vd 230428); đổi sang ngày ở expiry-parser. */
  expiryRaw: text(40),
  quantity: money,
});

export const ocrProductSchema = z.object({
  rawProductName: z.string().trim().min(1).max(300),
  unitPrice: money,
  discountedPrice: money,
  orderedQuantity: money,
  deliveredQuantity: money,
  totalAmount: money,
  lots: z.array(ocrLotSchema).max(50).catch([]),
  /** Lý do OCR cục bộ không chắc chắn (rỗng khi đã qua kiểm chứng chéo hoặc do LLM đọc). */
  reviewReasons: z.array(z.string()).catch([]),
});

export const ocrInvoiceSchema = z.object({
  providerName: z.string().trim().max(200).nullable().catch(null),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().catch(null),
  subtotal: money,
  /** Số tiền "voucher giảm giá" ở cuối hóa đơn (số dương, 0 nếu không có). */
  voucherAmount: money,
  products: z.array(ocrProductSchema).max(300),
});

export type OcrLot = z.infer<typeof ocrLotSchema>;
export type OcrProduct = z.infer<typeof ocrProductSchema>;
export type OcrInvoice = z.infer<typeof ocrInvoiceSchema>;

export type OcrEngineInput = { image: Buffer; contentType: string };

/** Engine OCR cắm được: local (Tesseract), sidecar (PaddleOCR) hoặc LLM. */
export interface OcrEngine {
  readonly name: string;
  extract(input: OcrEngineInput): Promise<OcrInvoice>;
}

export const OCR_ALLOWED_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const OCR_MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Đọc JSON do LLM trả về một cách chịu lỗi: bóc hàng rào markdown, bóc mảng bọc ngoài,
 * và bỏ từng sản phẩm không hợp lệ thay vì làm hỏng cả hóa đơn.
 */
export function parseInvoiceJson(raw: string): OcrInvoice {
  const text = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  let value: unknown = JSON.parse(text || "{}");
  if (Array.isArray(value)) value = value.length === 1 && typeof value[0] === "object" ? value[0] : { products: value };
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const products = (Array.isArray(record.products) ? record.products : []).flatMap((item) => {
    const parsed = ocrProductSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  return ocrInvoiceSchema.parse({ ...record, products });
}
