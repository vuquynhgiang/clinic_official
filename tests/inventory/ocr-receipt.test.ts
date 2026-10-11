import { describe, expect, it } from "vitest";
import { defaultSalePrice, guessPackSize, toBaseUnitLine } from "@/shared/ocr-receipt-line";
import { parseExpiryRaw } from "@/server/inventory/ocr/expiry-parser";
import { flattenInvoice } from "@/server/inventory/ocr/invoice-flattener";
import { matchMedicine, normalizeMedicineName } from "@/server/inventory/ocr/medicine-matcher";
import { ocrInvoiceSchema, parseInvoiceJson, type OcrInvoice, type OcrProduct } from "@/server/inventory/ocr/ocr-schema";

const medicines = [
  { id: "1", name: "Deslomine 5mg" },
  { id: "2", name: "Paracetamol 500mg" },
];

describe("ocr medicine matcher", () => {
  it("bỏ dấu, ngoặc đóng gói và ký tự lạ khi chuẩn hóa", () => {
    expect(normalizeMedicineName("Đau Đầu (H/30v) Abbott")).toBe("dau dau abbott");
  });

  it("match tên hóa đơn dài chứa tên thuốc trong DB", () => {
    expect(matchMedicine("Deslomine Desloratadin 5mg Abbott (H/30v)", medicines)?.medicineId).toBe("1");
  });

  it("chịu lỗi OCR nhỏ", () => {
    expect(matchMedicine("Paracetamo1 500mg", medicines)?.medicineId).toBe("2");
  });

  it("trả null khi không có thuốc tương đồng", () => {
    expect(matchMedicine("Thuốc lạ hoắc chưa từng có", medicines)).toBeNull();
  });
});

describe("ocr invoice schema", () => {
  it("chuẩn hóa dữ liệu thiếu/sai thay vì ném lỗi", () => {
    const parsed = ocrInvoiceSchema.parse({ invoiceDate: "bad", products: [{ rawProductName: "A", deliveredQuantity: "x" }] });
    expect(parsed.invoiceDate).toBeNull();
    expect(parsed.products[0]).toMatchObject({ deliveredQuantity: 0, lots: [] });
  });
});

describe("parseExpiryRaw", () => {
  it.each([
    ["230428", "2028-04-23"],
    ["191027", "2027-10-19"],
    ["04/28", "2028-04-30"],
    ["23/04/2028", "2028-04-23"],
    ["310228", null],
    ["", null],
    ["abc", null],
  ])("%s -> %s", (raw, expected) => expect(parseExpiryRaw(raw)).toBe(expected));
});

const lot = (lotNumber: string, expiryRaw: string, quantity: number) => ({ lotNumber, expiryRaw, quantity });
const product = (over: Partial<OcrProduct>): OcrProduct => ({ rawProductName: "X", unitPrice: 0, discountedPrice: 0, orderedQuantity: 0, deliveredQuantity: 0, totalAmount: 0, lots: [], reviewReasons: [], ...over });
const invoice = (...products: OcrProduct[]): OcrInvoice => ({ providerName: "Buymed", invoiceDate: null, subtotal: 0, voucherAmount: 0, products });

describe("flattenInvoice (hóa đơn Buymed)", () => {
  const today = "2026-07-16";

  it("tách mỗi lô con thành một dòng, kế thừa giá sau chiết khấu từ dòng cha", () => {
    const lines = flattenInvoice(invoice(product({ rawProductName: "Deslomine", unitPrice: 79200, discountedPrice: 78180, orderedQuantity: 10, deliveredQuantity: 10, totalAmount: 792000, lots: [lot("3001183", "230428", 5), lot("3000973", "191027", 5)] })), today);
    expect(lines.map((l) => [l.lotNumber, l.expiryDate, l.quantity, l.purchasePrice, l.warnings])).toEqual([
      ["3001183", "2028-04-23", 5, 78180, []],
      ["3000973", "2027-10-19", 5, 78180, []],
    ]);
  });

  it("sản phẩm một dòng lấy số lượng theo đã giao (Glucose đặt 10, giao 7)", () => {
    const [line] = flattenInvoice(invoice(product({ unitPrice: 78000, discountedPrice: 77000, orderedQuantity: 10, deliveredQuantity: 7, totalAmount: 546000, lots: [lot("86UEA002", "050529", 10)] })), today);
    expect(line).toMatchObject({ quantity: 7, included: true, warnings: [] });
  });

  it("bỏ dòng giao 0 và dòng giá 0, nhưng vẫn hiển thị", () => {
    const lines = flattenInvoice(invoice(product({ unitPrice: 94300, discountedPrice: 93100, orderedQuantity: 3 }), product({ rawProductName: "Tờ rơi", deliveredQuantity: 1, lots: [lot("02062026", "020631", 1)] })), today);
    expect(lines.map((l) => [l.included, l.skipReason])).toEqual([[false, "NOT_DELIVERED"], [false, "ZERO_PRICE"]]);
  });

  it("cảnh báo khi đơn giá × đã giao lệch thành tiền, hoặc tổng lô lệch đã giao", () => {
    const lines = flattenInvoice(invoice(product({ unitPrice: 78100, discountedPrice: 77090, deliveredQuantity: 10, totalAmount: 761000, lots: [lot("A", "290429", 4), lot("B", "290429", 4)] })), today);
    expect(lines[0].warnings).toEqual(["AMOUNT_MISMATCH", "LOT_QUANTITY_MISMATCH"]);
  });

  it("cảnh báo thiếu lô, thiếu/hết hạn HSD", () => {
    const lines = flattenInvoice(invoice(product({ unitPrice: 1, discountedPrice: 1, deliveredQuantity: 1, totalAmount: 1 }), product({ unitPrice: 1, discountedPrice: 1, deliveredQuantity: 1, totalAmount: 1, lots: [lot("L", "010125", 1)] })), today);
    expect(lines[0].warnings).toEqual(["MISSING_LOT", "MISSING_EXPIRY"]);
    expect(lines[1].warnings).toEqual(["EXPIRED"]);
  });
});

describe("quy đổi dòng hóa đơn sang đơn vị cơ sở", () => {
  it("10 hộp (H/30v) giá 78.180/hộp -> 300 Cái, 2.606/Cái", () => {
    expect(toBaseUnitLine(10, 78180, 30)).toEqual({ quantity: 300, purchasePrice: 2606 });
  });

  it("quy đổi 1 giữ nguyên", () => {
    expect(toBaseUnitLine(7, 77000, 1)).toEqual({ quantity: 7, purchasePrice: 77000 });
  });

  it("giá bán: giữ giá thuốc nếu không thấp hơn giá mua, nếu không thì +20%", () => {
    expect(defaultSalePrice(3000, 2606)).toBe(3000);
    expect(defaultSalePrice(2000, 2606)).toBe(3127);
  });

  it.each([["Deslomine (H/30v)", 30], ["Phosphalugel (hộp/26gói/20gram)", 26], ["Gạc (H/100M)", 100], ["Không có quy cách", null]])("guessPackSize %s", (name, expected) => {
    expect(guessPackSize(name as string)).toBe(expected);
  });
});

describe("parseInvoiceJson (đọc JSON do LLM trả về)", () => {
  it("bóc mảng bọc ngoài và hàng rào markdown", () => {
    const body = '```json\n[{"providerName":"X","products":[{"rawProductName":"A","unitPrice":1,"deliveredQuantity":2}]}]\n```';
    expect(parseInvoiceJson(body).products[0]).toMatchObject({ rawProductName: "A", unitPrice: 1, deliveredQuantity: 2 });
  });

  it("bỏ sản phẩm hỏng, giữ phần còn lại", () => {
    const parsed = parseInvoiceJson(JSON.stringify({ products: [{ rawProductName: "" }, { rawProductName: "B" }, "rác"] }));
    expect(parsed.products.map((p) => p.rawProductName)).toEqual(["B"]);
  });
});
