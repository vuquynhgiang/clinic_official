import { afterEach, describe, expect, it, vi } from "vitest";
import { clinicToday, clinicTodayDate, dateOnlyToDate, dateToDateOnly, formatDateOnlyVi, isDateOnly } from "@/shared/clinic-date";
import { defaultLotNumber, parseInventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { dateValue } from "@/server/inventory/domain/inventory-document-command";

const medicineId = "11111111-1111-4111-8111-111111111111";
const locationId = "22222222-2222-4222-8222-222222222222";

afterEach(() => { vi.useRealTimers(); });

describe("clinic-date", () => {
  it("xác định hôm nay theo Asia/Ho_Chi_Minh, không theo UTC", () => {
    expect(clinicToday(new Date("2026-09-23T16:59:59.000Z"))).toBe("2026-09-23");
    expect(clinicToday(new Date("2026-09-23T17:00:00.000Z"))).toBe("2026-09-24");
    expect(clinicTodayDate(new Date("2026-09-23T18:30:00.000Z")).toISOString()).toBe("2026-09-24T00:00:00.000Z");
  });

  it("chỉ nhận ngày lịch YYYY-MM-DD có thật", () => {
    expect(isDateOnly("2026-09-24")).toBe(true);
    expect(isDateOnly("2026-02-30")).toBe(false);
    expect(isDateOnly("2026-9-24")).toBe(false);
    expect(isDateOnly("2026-09-24T00:00:00.000Z")).toBe(false);
    expect(isDateOnly(undefined)).toBe(false);
  });

  it("ngày lịch đi qua Date 00:00 UTC và quay lại không lệch", () => {
    expect(dateOnlyToDate("2027-03-31").toISOString()).toBe("2027-03-31T00:00:00.000Z");
    expect(dateToDateOnly(dateOnlyToDate("2027-03-31"))).toBe("2027-03-31");
    expect(formatDateOnlyVi("2027-03-31T00:00:00.000Z")).toBe(formatDateOnlyVi("2027-03-31"));
    expect(formatDateOnlyVi("2027-03-31")).toContain("31");
    expect(formatDateOnlyVi("không phải ngày")).toBe("—");
  });
});

describe("ngày phiếu nhập kho", () => {
  it("giữ nguyên ngày nhập và hạn dùng client gửi, biểu diễn ở 00:00 UTC", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-24T03:00:00.000Z"));
    const input = parseInventoryReceiptInput({ receiptDate: "2026-09-24", locationId, lines: [{ medicineId, expiredDate: "2027-03-31", quantity: 1, purchasePrice: 0 }] });
    expect(input.receiptDate.toISOString()).toBe("2026-09-24T00:00:00.000Z");
    expect(input.lines[0].expiredDate.toISOString()).toBe("2027-03-31T00:00:00.000Z");
    expect(input.lines[0].lotNumber).toBe("24092026");
  });

  it("mặc định ngày nhập theo ngày phòng khám lúc 0h-7h sáng", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-23T18:30:00.000Z"));
    const input = parseInventoryReceiptInput({ locationId, lines: [{ medicineId, expiredDate: "2026-09-25", quantity: 1, purchasePrice: 0 }] });
    expect(input.receiptDate.toISOString()).toBe("2026-09-24T00:00:00.000Z");
    expect(defaultLotNumber(input.receiptDate)).toBe("24092026");
  });

  it("D61: hạn dùng phải sau hôm nay theo ngày phòng khám (FEFO coi hạn đến hôm nay là hết hạn)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-23T18:30:00.000Z")); // 01:30 ngày 24/09 giờ phòng khám
    const line = { medicineId, quantity: 1, purchasePrice: 0 };
    expect(() => parseInventoryReceiptInput({ receiptDate: "2026-09-24", locationId, lines: [{ ...line, expiredDate: "2026-09-25" }] })).not.toThrow();
    expect(() => parseInventoryReceiptInput({ receiptDate: "2026-09-24", locationId, lines: [{ ...line, expiredDate: "2026-09-24" }] })).toThrow("Hạn dùng phải sau hôm nay");
    expect(() => parseInventoryReceiptInput({ receiptDate: "2026-09-23", locationId, lines: [{ ...line, expiredDate: "2026-09-23" }] })).toThrow();
  });
});

describe("ngày phiếu kiểm kê/chuyển kho/xuất kho", () => {
  it("mặc định theo ngày phòng khám khi client không gửi ngày", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-23T18:30:00.000Z"));
    expect(dateValue({ reason: "Kiểm kê", lines: [] }, "COUNT").toISOString()).toBe("2026-09-24T00:00:00.000Z");
  });

  it("dùng ngày client gửi theo field subtype hoặc date", () => {
    expect(dateValue({ countDate: "2026-09-20", reason: "Kiểm kê", lines: [] }, "COUNT").toISOString()).toBe("2026-09-20T00:00:00.000Z");
    expect(dateValue({ date: "2026-09-21", reason: "Chuyển", lines: [] }, "TRANSFER").toISOString()).toBe("2026-09-21T00:00:00.000Z");
  });
});

describe("clinicDayRange: một ngày lịch thành khoảng thời điểm theo timezone phòng khám", () => {
  it("Asia/Ho_Chi_Minh: 00:00 giờ phòng khám = 17:00 UTC hôm trước; đủ 24 giờ", async () => {
    const { clinicDayRange } = await import("@/shared/clinic-date");
    const { start, end } = clinicDayRange("2026-11-30");
    expect(start.toISOString()).toBe("2026-11-29T17:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-30T17:00:00.000Z");
  });

  it("timezone có giờ mùa hè tính đúng offset của từng ngày (không cố định +07:00)", async () => {
    const { clinicDayRange } = await import("@/shared/clinic-date");
    const summer = clinicDayRange("2026-07-01", "Europe/Berlin");
    expect(summer.start.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    const switchDay = clinicDayRange("2026-03-29", "Europe/Berlin"); // ngày đổi giờ: 23 giờ
    expect((switchDay.end.getTime() - switchDay.start.getTime()) / 3_600_000).toBe(23);
  });
});

