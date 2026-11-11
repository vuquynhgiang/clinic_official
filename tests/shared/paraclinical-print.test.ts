import { describe, expect, it } from "vitest";
import { DEFAULT_SERVICE_PRINT, resolveServicePrint } from "../../src/shared/paraclinical-print";

describe("cấu hình in riêng của dịch vụ cận lâm sàng", () => {
  it("thiếu hoặc hỏng thì dùng mặc định, hợp lệ thì dùng đúng", () => {
    expect(resolveServicePrint(null)).toEqual(DEFAULT_SERVICE_PRINT);
    expect(resolveServicePrint({ rác: 1 })).toEqual(DEFAULT_SERVICE_PRINT);
    expect(resolveServicePrint({ layout: "TEXT_ONLY", title: "T", maxImages: null, signers: null })).toMatchObject({ layout: "TEXT_ONLY", title: "T" });
  });
});
