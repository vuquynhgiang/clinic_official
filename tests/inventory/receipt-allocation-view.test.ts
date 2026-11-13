import { describe, expect, it } from "vitest";
import { allocatedQty, fillRemaining, groupByLocation, isFullyAllocated, maxAt, remainingQty, setAllocation, withLineQuantity } from "@/app/(clinic)/inventory/receipts/receipt-allocations";

const line = (quantity: number, allocations: Array<{ locationId: string; quantity: number }> = []) => ({ quantity: String(quantity), allocations });

describe("phân bổ vị trí phiếu nhập", () => {
  it("tính phần còn lại và đủ/thiếu", () => {
    expect(remainingQty(line(10, [{ locationId: "a", quantity: 6 }]))).toBe(4);
    expect(isFullyAllocated(line(10, [{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 4 }]))).toBe(true);
    expect(isFullyAllocated(line(10))).toBe(false);
  });
  it("đặt số lượng tại vị trí: thêm, sửa và bỏ khi về 0", () => {
    const one = setAllocation([], "a", 5);
    expect(one).toEqual([{ locationId: "a", quantity: 5 }]);
    expect(setAllocation(one, "a", 7)).toEqual([{ locationId: "a", quantity: 7 }]);
    expect(setAllocation(one, "a", 0)).toEqual([]);
    expect(allocatedQty(setAllocation(one, "b", 3))).toBe(8);
  });
  it("đổi số lượng dòng: một vị trí đủ thì đi theo, nhiều vị trí thì cắt phần vượt từ cuối", () => {
    expect(withLineQuantity(line(10, [{ locationId: "a", quantity: 10 }]), 12).allocations).toEqual([{ locationId: "a", quantity: 12 }]);
    const cut = withLineQuantity(line(10, [{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 4 }]), 7);
    expect(cut.allocations).toEqual([{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 1 }]);
    expect(withLineQuantity(line(10, [{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 4 }]), 5).allocations).toEqual([{ locationId: "a", quantity: 5 }]);
  });
  it("tối đa tại một vị trí và xếp phần còn lại vào một vị trí", () => {
    const l = line(10, [{ locationId: "a", quantity: 6 }]);
    expect(maxAt(l, "a")).toBe(10);
    expect(maxAt(l, "b")).toBe(4);
    const filled = fillRemaining([l, line(5)], "b");
    expect(filled.map((item) => item.allocations)).toEqual([[{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 4 }], [{ locationId: "b", quantity: 5 }]]);
  });
  it("gom theo vị trí cho view theo vị trí", () => {
    const groups = groupByLocation([line(10, [{ locationId: "a", quantity: 6 }, { locationId: "b", quantity: 4 }]), line(5, [{ locationId: "a", quantity: 5 }])]);
    expect(groups.get("a")).toEqual([{ lineIndex: 0, quantity: 6 }, { lineIndex: 1, quantity: 5 }]);
    expect(groups.get("b")).toEqual([{ lineIndex: 0, quantity: 4 }]);
  });
});
