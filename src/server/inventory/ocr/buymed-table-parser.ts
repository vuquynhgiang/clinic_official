import type { OcrLot, OcrInvoice, OcrProduct } from "./ocr-schema";
import type { OcrWord } from "./ocr-words";

/**
 * Parser theo template phiếu giao hàng Buymed: các cột cố định
 * STT | Sản phẩm | Số Lô | HSD | Đơn giá | Giá sau CK | Đã đặt | Đã giao | Thành tiền.
 * Cột được xác định theo tọa độ x của dòng tiêu đề, không theo thứ tự chữ, vì OCR hay dính/rớt token.
 */

export type ReviewReason = "PRICE_ANOMALY" | "AMOUNT_MISMATCH" | "QUANTITY_ANOMALY" | "LOT_UNREADABLE" | "LOT_QUANTITY_MISMATCH" | "NAME_EMPTY";

export type ProductBlock = {
  productIndex: number;
  /** Khoảng y (pixel của ảnh đã tiền xử lý) mà sản phẩm chiếm, dùng để cắt vùng gửi LLM khi cần kiểm tra lại. */
  yTop: number;
  yBottom: number;
  reasons: ReviewReason[];
};

export type BuymedParseResult = { invoice: OcrInvoice; blocks: ProductBlock[]; headerTop: number; headerBottom: number };

type Zone = "name" | "lot" | "hsd" | "unit" | "discounted" | "ordered" | "delivered" | "total";
type Row = { cy: number; top: number; bottom: number; cells: Record<Zone, string>; text: string };

export function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const centerY = (word: OcrWord) => (word.y0 + word.y1) / 2;
const centerX = (word: OcrWord) => (word.x0 + word.x1) / 2;
const digits = (value: string) => value.replace(/\D/g, "");

/** Độ dốc dòng chữ tại độ cao y: slope = base + perY * y (ảnh chụp phối cảnh nên góc nghiêng đổi theo y). */
type Skew = { base: number; perY: number };

/**
 * Ảnh chụp bằng điện thoại bị nghiêng/phối cảnh: cùng một dòng lệch y tới vài chục pixel giữa cột tên và cột tiền,
 * chiều lệch còn đổi dấu từ đầu đến cuối trang. Ước lượng bằng hồi quy dy/dx theo y trên các cặp số ở cột đơn giá và
 * cột thành tiền: hai cột này chỉ có ở dòng cha (cách nhau ≥ ~90px) nên ghép theo độ cao gần nhất không nhầm dòng.
 */
function estimateSkew(words: OcrWord[], unitRange: [number, number], totalStart: number): Skew {
  const money = (word: OcrWord) => digits(word.text).length >= 3;
  const left = words.filter((word) => money(word) && centerX(word) >= unitRange[0] && centerX(word) < unitRange[1]);
  const right = words.filter((word) => money(word) && centerX(word) >= totalStart);
  const samples: { y: number; slope: number }[] = [];
  for (const a of left) {
    const b = right.filter((word) => Math.abs(centerY(word) - centerY(a)) < 45).sort((p, q) => Math.abs(centerY(p) - centerY(a)) - Math.abs(centerY(q) - centerY(a)))[0];
    if (b) samples.push({ y: centerY(a), slope: (centerY(b) - centerY(a)) / (centerX(b) - centerX(a)) });
  }
  if (samples.length < 3) return { base: 0, perY: 0 };
  const meanY = samples.reduce((sum, item) => sum + item.y, 0) / samples.length;
  const meanSlope = samples.reduce((sum, item) => sum + item.slope, 0) / samples.length;
  const variance = samples.reduce((sum, item) => sum + (item.y - meanY) ** 2, 0);
  const perY = variance === 0 ? 0 : samples.reduce((sum, item) => sum + (item.y - meanY) * (item.slope - meanSlope), 0) / variance;
  const base = meanSlope - perY * meanY;
  const slopeAt = (y: number) => base + perY * y;
  const maxY = Math.max(...samples.map((item) => item.y));
  return Math.abs(slopeAt(0)) < 0.1 && Math.abs(slopeAt(maxY)) < 0.1 ? { base, perY } : { base: meanSlope, perY: 0 };
}

function groupRows(words: OcrWord[], tolerance: number, skew: Skew): { cy: number; words: OcrWord[] }[] {
  const adjusted = (word: OcrWord) => centerY(word) - (skew.base + skew.perY * centerY(word)) * centerX(word);
  const rows: { cy: number; words: OcrWord[] }[] = [];
  for (const word of [...words].sort((a, b) => adjusted(a) - adjusted(b))) {
    const row = rows.find((candidate) => Math.abs(candidate.cy - adjusted(word)) <= tolerance);
    if (row) { row.words.push(word); row.cy = row.words.reduce((sum, item) => sum + adjusted(item), 0) / row.words.length; }
    else rows.push({ cy: adjusted(word), words: [word] });
  }
  return rows.sort((a, b) => a.cy - b.cy).map((row) => ({ cy: row.cy, words: row.words.sort((a, b) => a.x0 - b.x0) }));
}

/** Số tiền ở cuối dòng chân hóa đơn; dấu cách ngăn hàng nghìn (`-262 400`) làm OCR tách thành nhiều token. */
function footerAmount(rowWords: OcrWord[]): number {
  const tokens = rowWords.map((word) => word.text.trim());
  let end = tokens.length - 1;
  while (end >= 0 && !/\d/.test(tokens[end])) end -= 1;
  let start = end;
  while (start - 1 >= 0 && /^[-−–]?[\d.,]+$/.test(tokens[start - 1])) start -= 1;
  return end < 0 ? 0 : Number(digits(tokens.slice(start, end + 1).join("")).slice(0, 10)) || 0;
}

const toInt = (value: string) => { const text = digits(value); return text === "" ? null : Number(text.slice(0, 10)); };

/** Gom các giá trị x gần nhau thành cụm; chỉ giữ cụm có ít nhất `minSize` phần tử, sắp theo x. */
function clusterX(values: number[], gap: number, minSize: number): { min: number; mean: number; size: number }[] {
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const value of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && value - last[last.length - 1] <= gap) last.push(value); else clusters.push([value]);
  }
  return clusters.filter((cluster) => cluster.length >= minSize).map((cluster) => ({ min: cluster[0], mean: cluster.reduce((sum, value) => sum + value, 0) / cluster.length, size: cluster.length }));
}

/**
 * Định vị các cột từ chính dữ liệu trong thân bảng thay vì chữ tiêu đề (tiêu đề nhỏ, xám nên OCR đọc sai thất thường):
 * 3 cụm số tiền (đơn giá, giá sau CK, thành tiền), 2 cụm số nguyên nhỏ ở giữa (đã đặt, đã giao), 2 cụm mã 5–9 ký tự
 * bên trái (số lô, HSD). Không đủ cụm theo đúng thứ tự thì coi như không phải mẫu này.
 */
function calibrateColumns(words: OcrWord[]): { starts: [Zone, number][]; firstMoneyY: number; unitRange: [number, number]; totalStart: number } | null {
  const pageWidth = Math.max(...words.map((word) => word.x1), 0);
  if (pageWidth < 400) return null;
  const gap = 0.02 * pageWidth;
  const text = (word: OcrWord) => word.text.trim();
  const money = words.filter((word) => /^\d{1,3}([.,]\d{3})+$/.test(text(word)));
  const moneyClusters = clusterX(money.map((word) => word.x0), gap, 3).sort((a, b) => b.size - a.size).slice(0, 3).sort((a, b) => a.min - b.min);
  if (moneyClusters.length < 3) return null;
  const [unit, discounted, total] = moneyClusters;
  const small = words.filter((word) => /^\d{1,2}$/.test(text(word)) && word.x0 > discounted.mean + gap && word.x0 < total.min - gap);
  const quantityClusters = clusterX(small.map((word) => word.x0), gap, 3).sort((a, b) => b.size - a.size).slice(0, 2).sort((a, b) => a.min - b.min);
  if (quantityClusters.length < 2) return null;
  const [ordered, delivered] = quantityClusters;
  const codes = words.filter((word) => /^[0-9A-Za-z]{5,9}$/.test(text(word)) && (text(word).match(/\d/g)?.length ?? 0) >= 4 && word.x0 > 0.2 * pageWidth && word.x0 < unit.min - gap);
  const codeClusters = clusterX(codes.map((word) => word.x0), gap, 3).sort((a, b) => b.size - a.size).slice(0, 2).sort((a, b) => a.min - b.min);
  if (codeClusters.length < 2) return null;
  const [lot, hsd] = codeClusters;
  const margin = 0.02 * pageWidth;
  const firstMoneyY = Math.min(...money.filter((word) => word.x0 >= unit.min - gap && word.x0 <= total.mean + gap).map(centerY));
  return {
    starts: [["name", 0.075 * pageWidth], ["lot", lot.min - margin], ["hsd", hsd.min - margin], ["unit", unit.min - margin], ["discounted", discounted.min - margin], ["ordered", ordered.min - margin], ["delivered", delivered.min - margin], ["total", total.min - margin]],
    firstMoneyY, unitRange: [unit.min - margin, discounted.min - margin], totalStart: total.min - margin,
  };
}

/**
 * Dựng lại các dòng chữ của trang (đã hiệu chỉnh nghiêng khi nhận ra bảng) để đưa văn bản có bố cục cho LLM
 * không có khả năng đọc ảnh. Không cần biết nhà cung cấp nào.
 */
export function reconstructRows(words: OcrWord[]): OcrWord[][] {
  if (words.length === 0) return [];
  const heights = words.map((word) => word.y1 - word.y0).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] ?? 20;
  const layout = calibrateColumns(words);
  const skew = layout ? estimateSkew(words, layout.unitRange, layout.totalStart) : { base: 0, perY: 0 };
  return groupRows(words, Math.max(8, medianHeight * 0.45), skew).map((row) => row.words);
}

export function parseBuymedTable(words: OcrWord[]): BuymedParseResult | null {
  const layout = calibrateColumns(words);
  if (!layout) return null;
  const { starts } = layout;
  const zoneOf = (x: number): Zone | null => { let zone: Zone | null = null; for (const [name, start] of starts) if (x >= start) zone = name; return zone; };

  // Vùng tiêu đề cột nằm ngay phía trên dòng sản phẩm đầu tiên; dùng để ghép kèm khi gửi LLM kiểm tra lại một số dòng.
  const headerTop = Math.max(0, layout.firstMoneyY - 230);
  const headerBottom = layout.firstMoneyY - 30;
  const body = words.filter((word) => centerY(word) > headerBottom - 120);
  const heights = body.map((word) => word.y1 - word.y0).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] ?? 20;

  const rows: Row[] = [];
  let subtotal = 0;
  let voucherAmount = 0;
  let inFooter = false;
  const skew = estimateSkew(body, layout.unitRange, layout.totalStart);
  for (const { cy: rowCy, words: rowWords } of groupRows(body, Math.max(8, medianHeight * 0.45), skew)) {
    const text = fold(rowWords.map((word) => word.text).join(""));
    if (text.includes("tamtinh") || text.includes("voucher")) {
      // Chân hóa đơn: lấy số tiền cuối dòng ("Tạm tính 14.041.260", "Voucher giảm giá -262.400"), không còn sản phẩm nào phía sau.
      // Nhãn và số tiền có thể bị gom vào hai dòng khác nhau sau hiệu chỉnh nghiêng; lấy theo độ cao thực của nhãn.
      const labelY = rowWords.reduce((sum, word) => sum + centerY(word), 0) / rowWords.length;
      const labelX = Math.min(...rowWords.map((word) => word.x0));
      const sameLine = body.filter((word) => word.x0 >= labelX && Math.abs(centerY(word) - labelY) <= medianHeight * 1.2).sort((a, b) => a.x0 - b.x0);
      const value = footerAmount(sameLine);
      if (text.includes("tamtinh")) subtotal = value; else voucherAmount = value;
      inFooter = true;
      continue;
    }
    if (inFooter) continue;
    const cells: Record<Zone, string> = { name: "", lot: "", hsd: "", unit: "", discounted: "", ordered: "", delivered: "", total: "" };
    for (const word of rowWords) {
      const pieces = new Map<Zone, string>();
      for (const symbol of word.symbols.length > 0 ? word.symbols : [{ char: word.text, x0: word.x0, x1: word.x1 }]) {
        const zone = zoneOf(symbol.x0);
        if (zone) pieces.set(zone, (pieces.get(zone) ?? "") + symbol.char);
      }
      for (const [zone, piece] of pieces) cells[zone] = cells[zone] ? `${cells[zone]} ${piece}` : piece;
    }
    rows.push({ cy: rowCy, top: Math.min(...rowWords.map((word) => word.y0)), bottom: Math.max(...rowWords.map((word) => word.y1)), cells, text });
  }

  const products: OcrProduct[] = [];
  const blocks: ProductBlock[] = [];
  const cleanName = (value: string) => value.replace(/^[^\p{L}\d]+/u, "").replace(/\s+/g, " ").trim();
  const lotCode = (value: string) => value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const kindOf = (row: Row): "parent" | "lot" | "name" | "other" => {
    if (/\d/.test(row.cells.unit) || /\d/.test(row.cells.discounted)) return "parent";
    if (row.cells.lot.trim() || row.cells.hsd.trim()) return "lot";
    return row.cells.name.trim() ? "name" : "other";
  };
  const kinds = rows.map(kindOf);
  const productAt = new Map<number, number>();
  const nameParts: { y: number; text: string }[][] = [];
  let currentIndex = -1;

  rows.forEach((row, rowIndex) => {
    const { cells } = row;
    const kind = kinds[rowIndex];
    if (kind === "parent") {
      const ordered = toInt(cells.ordered) ?? 0;
      const delivered = toInt(cells.delivered);
      const product: OcrProduct = {
        rawProductName: "", unitPrice: toInt(cells.unit) ?? 0, discountedPrice: toInt(cells.discounted) ?? 0,
        orderedQuantity: ordered, deliveredQuantity: delivered ?? ordered, totalAmount: toInt(cells.total) ?? 0, lots: [], reviewReasons: [],
      };
      if (lotCode(cells.lot) || digits(cells.hsd)) product.lots.push({ lotNumber: lotCode(cells.lot), expiryRaw: digits(cells.hsd), quantity: product.deliveredQuantity });
      productAt.set(rowIndex, products.length);
      nameParts.push(cells.name.trim() ? [{ y: row.cy, text: cells.name }] : []);
      blocks.push({ productIndex: products.length, yTop: row.top, yBottom: row.bottom, reasons: [] });
      products.push(product);
      currentIndex = products.length - 1;
    } else if (kind === "lot" && currentIndex >= 0) {
      products[currentIndex].lots.push({ lotNumber: lotCode(cells.lot), expiryRaw: digits(cells.hsd), quantity: toInt(cells.ordered) ?? 0 });
      blocks[currentIndex].yBottom = Math.max(blocks[currentIndex].yBottom, row.bottom);
    }
  });

  // Tên sản phẩm thường xuống hai dòng nằm quanh dòng số liệu nên dòng tên thuộc về sản phẩm gần nhất theo y.
  // Dòng tên nằm giữa các dòng lô con (chỉ lặp lại tên) thì bỏ qua.
  const maxNameDistance = 3 * medianHeight;
  rows.forEach((row, rowIndex) => {
    if (kinds[rowIndex] !== "name") return;
    let previous = -1;
    for (let index = rowIndex - 1; index >= 0; index -= 1) if (kinds[index] === "parent" || kinds[index] === "lot") { previous = index; break; }
    let next = -1;
    for (let index = rowIndex + 1; index < rows.length; index += 1) if (kinds[index] === "parent") { next = index; break; }
    const distancePrevious = previous >= 0 ? row.cy - rows[previous].cy : Infinity;
    const distanceNext = next >= 0 ? rows[next].cy - row.cy : Infinity;
    if (Math.min(distancePrevious, distanceNext) > maxNameDistance) return;
    if (distanceNext < distancePrevious) {
      const target = productAt.get(next)!;
      nameParts[target].push({ y: row.cy, text: row.cells.name });
      blocks[target].yTop = Math.min(blocks[target].yTop, row.top);
    } else if (kinds[previous] === "parent") {
      const target = productAt.get(previous)!;
      nameParts[target].push({ y: row.cy, text: row.cells.name });
      blocks[target].yBottom = Math.max(blocks[target].yBottom, row.bottom);
    }
  });
  products.forEach((product, index) => { product.rawProductName = cleanName(nameParts[index].sort((a, b) => a.y - b.y).map((part) => part.text).join(" ")) || "(không đọc được tên)"; });

  for (const [index, product] of products.entries()) {
    const reasons = new Set<ReviewReason>();
    if (product.rawProductName.startsWith("(không đọc")) reasons.add("NAME_EMPTY");
    const priced = product.unitPrice > 0 || product.discountedPrice > 0;
    if (priced && (product.discountedPrice > product.unitPrice || product.discountedPrice < product.unitPrice * 0.7)) reasons.add("PRICE_ANOMALY");
    if (product.totalAmount > 0 && product.unitPrice * product.deliveredQuantity !== product.totalAmount) reasons.add("AMOUNT_MISMATCH");
    if (product.deliveredQuantity > product.orderedQuantity) reasons.add("QUANTITY_ANOMALY");
    if (product.deliveredQuantity > 0) {
      if (product.lots.length === 0 || product.lots.some((lot: OcrLot) => lot.lotNumber.length < 4 || !/\d/.test(lot.lotNumber) || lot.expiryRaw.length !== 6)) reasons.add("LOT_UNREADABLE");
      if (product.lots.length > 1 && product.lots.reduce((sum: number, lot: OcrLot) => sum + lot.quantity, 0) !== product.orderedQuantity) reasons.add("LOT_QUANTITY_MISMATCH");
    }
    blocks[index].reasons = [...reasons];
  }

  return { invoice: { providerName: "Buymed", invoiceDate: null, subtotal, voucherAmount, products }, blocks, headerTop, headerBottom };
}
