import { describe, expect, it } from "vitest";
import { defaultEntry, hasBaseUnitChoice, switchEntryUnit, toStored } from "@/app/(clinic)/inventory/receipts/receipt-entry-unit";

describe("đơn vị nhập trên phiếu nhập kho (lưu luôn theo đơn vị nhỏ nhất)", () => {
  it("nhập theo Hộp: số lượng nhân quy đổi, giá chia quy đổi", () => {
    expect(toStored({ entryUnit: "base", entryQuantity: 2, entryPrice: 50_000 }, 100)).toEqual({ quantity: 200, purchasePrice: 500, rounded: false, storedTotal: 100_000, enteredTotal: 100_000 });
  });

  it("giá chia không tròn thì làm tròn và báo lệch so với hóa đơn", () => {
    expect(toStored({ entryUnit: "base", entryQuantity: 2, entryPrice: 50_000 }, 14)).toEqual({ quantity: 28, purchasePrice: 3571, rounded: true, storedTotal: 99_988, enteredTotal: 100_000 });
  });

  it("nhập theo đơn vị nhỏ nhất hoặc thuốc không có quy đổi thì giữ nguyên", () => {
    expect(toStored({ entryUnit: "small", entryQuantity: 30, entryPrice: 700 }, 100)).toMatchObject({ quantity: 30, purchasePrice: 700, rounded: false });
    expect(toStored({ entryUnit: "base", entryQuantity: 3, entryPrice: 900 }, 1)).toMatchObject({ quantity: 3, purchasePrice: 900 });
  });

  it("đổi đơn vị giữ nguyên số lượng thực; sang Hộp mà không chia hết thì làm tròn số hộp", () => {
    expect(switchEntryUnit({ entryUnit: "base", entryQuantity: 2, entryPrice: 50_000 }, 100, "small")).toEqual({ entryUnit: "small", entryQuantity: 200, entryPrice: 500 });
    expect(switchEntryUnit({ entryUnit: "small", entryQuantity: 200, entryPrice: 500 }, 100, "base")).toEqual({ entryUnit: "base", entryQuantity: 2, entryPrice: 50_000 });
    expect(switchEntryUnit({ entryUnit: "small", entryQuantity: 150, entryPrice: 500 }, 100, "base").entryQuantity).toBe(2);
  });

  it("dòng mới: có quy đổi thì mặc định theo đơn vị cơ sở với giá mua của danh mục", () => {
    expect(defaultEntry({ conversionUnit: 100, unitBase: "Hộp", prescribingUnit: "Viên", purchasePrice: 50_000 })).toEqual({ entryUnit: "base", entryQuantity: 1, entryPrice: 50_000 });
    expect(defaultEntry({ conversionUnit: 1, purchasePrice: 2_000 })).toEqual({ entryUnit: "small", entryQuantity: 1, entryPrice: 2_000 });
    expect(defaultEntry(undefined)).toEqual({ entryUnit: "small", entryQuantity: 1, entryPrice: 0 });
    // Hộp 1 Chai: quy đổi 1 nhưng đơn vị cơ sở khác đơn vị kê đơn, vẫn mặc định và cho chọn Hộp.
    expect(defaultEntry({ conversionUnit: 1, unitBase: "Hộp", prescribingUnit: "Chai", purchasePrice: 45_000 })).toEqual({ entryUnit: "base", entryQuantity: 1, entryPrice: 45_000 });
    expect(hasBaseUnitChoice({ conversionUnit: 1, unitBase: "Chai", prescribingUnit: "Chai" })).toBe(false);
    expect(toStored({ entryUnit: "base", entryQuantity: 3, entryPrice: 45_000 }, 1)).toMatchObject({ quantity: 3, purchasePrice: 45_000, rounded: false });
  });
});
