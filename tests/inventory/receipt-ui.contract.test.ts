import { describe, expect, it } from "vitest";
import { toggleExpandedReceipt } from "@/app/(clinic)/inventory/receipts/receipt-management";

describe("receipt list interaction contract", () => {
  it("mở đúng một detail và click lần hai đóng detail", () => {
    expect(toggleExpandedReceipt(null, "receipt-1")).toBe("receipt-1");
    expect(toggleExpandedReceipt("receipt-1", "receipt-2")).toBe("receipt-2");
    expect(toggleExpandedReceipt("receipt-2", "receipt-2")).toBeNull();
  });
});
