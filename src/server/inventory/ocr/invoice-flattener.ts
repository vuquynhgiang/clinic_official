import { parseExpiryRaw } from "./expiry-parser";
import type { OcrInvoice, OcrProduct } from "./ocr-schema";

export type OcrWarning = "AMOUNT_MISMATCH" | "LOT_QUANTITY_MISMATCH" | "MISSING_LOT" | "MISSING_EXPIRY" | "EXPIRED" | "NEEDS_REVIEW";
export type OcrSkipReason = "NOT_DELIVERED" | "ZERO_PRICE";

/** Một dòng đề xuất cho phiếu nhập = một lô của một sản phẩm. */
export type OcrReceiptLine = {
  key: string;
  rawProductName: string;
  lotNumber: string;
  expiryDate: string | null;
  quantity: number;
  purchasePrice: number;
  /** Đơn giá in trên hóa đơn (trước chiết khấu); thành tiền trên hóa đơn = listPrice × số lượng. */
  listPrice: number;
  included: boolean;
  skipReason: OcrSkipReason | null;
  warnings: OcrWarning[];
};

function skipReason(product: OcrProduct): OcrSkipReason | null {
  if (product.deliveredQuantity === 0) return "NOT_DELIVERED";
  if (product.unitPrice === 0 && product.discountedPrice === 0) return "ZERO_PRICE";
  return null;
}

/** Giá mua là giá sau chiết khấu; thiếu thì lấy đơn giá. */
function purchasePriceOf(product: OcrProduct): number {
  return product.discountedPrice || product.unitPrice;
}

/**
 * Làm phẳng cấu trúc cha–con thành dòng phiếu nhập và kiểm chứng chéo.
 * Hóa đơn ghi thành tiền theo đơn giá trước chiết khấu nên đối chiếu: đơn giá × đã giao = thành tiền.
 */
export function flattenInvoice(invoice: OcrInvoice, today: string): OcrReceiptLine[] {
  return invoice.products.flatMap((product, productIndex) => {
    const reason = skipReason(product);
    const price = purchasePriceOf(product);
    const lots = product.lots.length > 0 ? product.lots : [{ lotNumber: "", expiryRaw: "", quantity: product.deliveredQuantity }];
    const lotSum = lots.reduce((sum, lot) => sum + lot.quantity, 0);
    const amountMismatch = product.totalAmount > 0 && product.unitPrice * product.deliveredQuantity !== product.totalAmount;
    // Một lô duy nhất: số lượng thực nhập là "đã giao". Nhiều lô: lô ghi theo "đã đặt" nên chỉ cảnh báo khi tổng lệch.
    const lotMismatch = lots.length > 1 && lotSum !== product.deliveredQuantity;

    return lots.map((lot, lotIndex): OcrReceiptLine => {
      const expiryDate = parseExpiryRaw(lot.expiryRaw);
      const warnings: OcrWarning[] = [];
      if (!lot.lotNumber) warnings.push("MISSING_LOT");
      if (!expiryDate) warnings.push("MISSING_EXPIRY");
      else if (expiryDate < today) warnings.push("EXPIRED");
      if (amountMismatch) warnings.push("AMOUNT_MISMATCH");
      if (lotMismatch) warnings.push("LOT_QUANTITY_MISMATCH");
      if (product.reviewReasons.length > 0) warnings.push("NEEDS_REVIEW");
      return {
        key: `${productIndex}-${lotIndex}`,
        rawProductName: product.rawProductName,
        lotNumber: lot.lotNumber,
        expiryDate,
        quantity: lots.length === 1 ? product.deliveredQuantity : lot.quantity,
        purchasePrice: price,
        listPrice: product.unitPrice,
        included: reason === null,
        skipReason: reason,
        warnings,
      };
    });
  });
}
