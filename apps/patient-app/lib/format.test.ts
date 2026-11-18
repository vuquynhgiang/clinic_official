import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatPhone, isValidPhone, parseBirthDate, profileTitle } from "./format";

describe("định dạng tiếng Việt", () => {
  it("ngày lịch giữ nguyên, thời điểm đổi sang giờ Việt Nam (có thể sang ngày kế)", () => {
    expect(formatDate("2026-11-17")).toBe("17/11/2026");
    expect(formatDate("2026-11-17T10:00:00.000Z")).toBe("17/11/2026");
    expect(formatDate("2026-11-17T18:30:00.000Z")).toBe("18/11/2026"); // 01:30 sáng hôm sau ở Việt Nam
    expect(formatDateTime("2026-11-17T03:05:00.000Z")).toBe("10:05 17/11/2026");
    expect(formatDate(null)).toBe("");
    expect(formatDate("hôm qua")).toBe("");
  });
  it("số điện thoại: hiển thị và kiểm tra theo cùng quy tắc với máy chủ", () => {
    expect(formatPhone("+84901234567")).toBe("0901 234 567");
    expect(formatPhone("0901234567")).toBe("0901 234 567");
    expect(formatPhone("123")).toBe("123");
    for (const ok of ["0901234567", "+84 901 234 567", "84901234567", "090-123-4567"]) expect(isValidPhone(ok)).toBe(true);
    for (const bad of ["", "123", "9012345678", "+8490123456", "abcdefghij"]) expect(isValidPhone(bad)).toBe(false);
  });
  it("ngày sinh dd/mm/yyyy đổi sang ISO; ngày không có thật thì null", () => {
    expect(parseBirthDate("5/3/1990")).toBe("1990-03-05");
    expect(parseBirthDate("20-05-1985")).toBe("1985-05-20");
    expect(parseBirthDate("30/02/2020")).toBeNull();
    expect(parseBirthDate("1990-03-05")).toBeNull();
    expect(parseBirthDate("")).toBeNull();
  });
  it("tên hồ sơ: dùng họ tên, chưa có thì Bản thân hoặc Người thân", () => {
    expect(profileTitle({ relation: "SELF", fullName: "  An " })).toBe("An");
    expect(profileTitle({ relation: "SELF", fullName: "" })).toBe("Bản thân");
    expect(profileTitle({ relation: "DEPENDENT", fullName: "" })).toBe("Người thân");
  });
});
