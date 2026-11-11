import { describe, expect, it } from "vitest";
import { buildPrescriptionCode, isValidPrescriptionCode, splitByPrescriptionGroup, suggestQuantityBase, totalDoseAmount } from "@/shared/national-prescription";

describe("mã đơn thuốc quốc gia", () => {
  it("dựng đúng 14 ký tự xxxxxyyyyyyy-z", () => {
    const code = buildPrescriptionCode("51001", "0012345", "c");
    expect(code).toBe("510010012345-c");
    expect(code).toHaveLength(14);
    expect(isValidPrescriptionCode(code)).toBe(true);
  });
  it("từ chối mã cơ sở hoặc phần ngẫu nhiên sai độ dài", () => {
    expect(() => buildPrescriptionCode("5100", "0012345", "c")).toThrow();
    expect(() => buildPrescriptionCode("51001", "12345", "c")).toThrow();
    expect(isValidPrescriptionCode("510010012345-x")).toBe(false);
    expect(isValidPrescriptionCode("51001001234-c")).toBe(false);
  });
});

describe("liều và số lượng gợi ý", () => {
  it("nhân liều × lần × ngày, tránh sai số dấu phẩy động", () => {
    expect(totalDoseAmount(0.5, 2, 7)).toBe(7);
    expect(totalDoseAmount(0.1, 3, 1)).toBe(0.3);
    expect(totalDoseAmount(1, null, 5)).toBeNull();
    expect(totalDoseAmount(0, 2, 5)).toBeNull();
  });
  it("làm tròn lên số đơn vị cơ sở theo quy đổi", () => {
    expect(suggestQuantityBase(1, 2, 7, 100)).toBe(1);
    expect(suggestQuantityBase(2, 3, 20, 100)).toBe(2);
    expect(suggestQuantityBase(2, 5, 10, 100)).toBe(1);
    expect(suggestQuantityBase(1, 2, 7, 1)).toBe(14);
    expect(suggestQuantityBase(null, 2, 7, 10)).toBeNull();
  });
});

describe("tách đơn theo nhóm", () => {
  it("giữ thứ tự c, h, n, y và bỏ nhóm rỗng", () => {
    const lines = [{ id: 1, g: "n" }, { id: 2, g: "c" }, { id: 3, g: "n" }] as const;
    const result = splitByPrescriptionGroup([...lines], (line) => line.g);
    expect(result.map((entry) => entry.group)).toEqual(["c", "n"]);
    expect(result[1].lines.map((line) => line.id)).toEqual([1, 3]);
  });
});
