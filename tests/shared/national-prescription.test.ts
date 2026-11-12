import { describe, expect, it } from "vitest";
import { buildPrescriptionCode, dailyDose, describeDose, isValidPrescriptionCode, splitByPrescriptionGroup, suggestQuantityBase, suggestQuantityForLine, totalDoseAmount } from "@/shared/national-prescription";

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
  it("làm tròn lên số đơn vị nhỏ nhất, không phụ thuộc quy đổi", () => {
    expect(suggestQuantityBase(1, 2, 7)).toBe(14);
    expect(suggestQuantityBase(0.5, 3, 5)).toBe(8);
    expect(suggestQuantityBase(2, 3, 20)).toBe(120);
    expect(suggestQuantityBase(null, 2, 7)).toBeNull();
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

describe("liều theo buổi, bữa ăn và khi cần", () => {
  const schedule = [{ slot: "evening" as const, dose: 2 }, { slot: "morning" as const, dose: 1 }];
  it("tổng liều ngày và số lượng gợi ý theo lịch", () => {
    expect(dailyDose({ doseSchedule: schedule })).toBe(3);
    expect(dailyDose({ dosePerTime: 0.5, timesPerDay: 3 })).toBe(1.5);
    expect(suggestQuantityForLine({ doseSchedule: schedule, days: 5 })).toBe(15);
    expect(suggestQuantityForLine({ dosePerTime: 1, timesPerDay: 3, days: 5 })).toBe(15);
    expect(suggestQuantityForLine({ dosePerTime: 0.5, timesPerDay: 3, days: 5 })).toBe(8);
    expect(suggestQuantityForLine({ doseSchedule: schedule })).toBeNull();
  });
  it("dòng khi cần không tự tính số lượng", () => {
    expect(suggestQuantityForLine({ dosePerTime: 1, timesPerDay: 3, days: 5, asNeeded: true })).toBeNull();
  });
  it("sinh câu cách dùng", () => {
    expect(describeDose({ doseSchedule: schedule, mealRelation: "AFTER", days: 5 }, "Viên", "Uống")).toBe("Uống sáng 1 viên, tối 2 viên, sau ăn, trong 5 ngày");
    expect(describeDose({ dosePerTime: 0.5, timesPerDay: 2, days: 7, mealRelation: "BEFORE" }, "Viên", null)).toBe("Dùng 0,5 viên × 2 lần/ngày, trước ăn, trong 7 ngày");
    expect(describeDose({ dosePerTime: 1, timesPerDay: 1, asNeeded: true }, "Viên", "Uống")).toBe("Uống 1 viên × 1 lần/ngày, khi cần");
    expect(describeDose({}, "Viên", "Uống")).toBe("");
  });
});
