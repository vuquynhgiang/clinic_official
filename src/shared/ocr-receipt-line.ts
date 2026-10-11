/** Hóa đơn ghi theo đơn vị bán (vd Hộp); dòng phiếu nhập luôn tính theo Cái (đơn vị cơ sở). */
export function toBaseUnitLine(invoiceQuantity: number, invoicePrice: number, conversionUnit: number): { quantity: number; purchasePrice: number } {
  const conversion = Math.max(1, Math.trunc(conversionUnit) || 1);
  return { quantity: invoiceQuantity * conversion, purchasePrice: Math.round(invoicePrice / conversion) };
}

/** Giữ giá bán hiện có của thuốc nếu không thấp hơn giá mua mới, ngược lại lấy giá mua + 20% như form phiếu nhập. */
export function defaultSalePrice(medicineSalePrice: number, purchasePricePerBase: number): number {
  return medicineSalePrice >= purchasePricePerBase ? medicineSalePrice : Math.round(purchasePricePerBase * 1.2);
}

/** Gợi ý quy cách từ tên trên hóa đơn: "(H/30v)" -> 30, "(hộp/26gói/20gram)" -> 26. */
export function guessPackSize(rawName: string): number | null {
  const match = /\((?:h|hộp|hop)\s*\/\s*(\d{1,5})/i.exec(rawName);
  const value = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}
