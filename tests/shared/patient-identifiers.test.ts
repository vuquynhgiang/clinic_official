import { describe, expect, it } from "vitest";
import { ageInMonths, isValidInsuranceNumber, needsGuardian, normalizeInsuranceNumber, socialInsuranceCode } from "../../src/shared/patient-identifiers";

describe("số thẻ BHYT", () => {
  it("chấp nhận thẻ mới 10 chữ số và thẻ cũ 15 ký tự (2 chữ, mức hưởng 1 đến 5, 2 số tỉnh, 10 số BHXH)", () => {
    expect(isValidInsuranceNumber("0123456789")).toBe(true);
    expect(isValidInsuranceNumber("HN4010123456789")).toBe(true);
    expect(isValidInsuranceNumber("DN1790001234567")).toBe(true);
  });
  it("từ chối sai độ dài, mức hưởng ngoài 1 đến 5, chữ ở chỗ số, thiếu chữ đầu", () => {
    expect(isValidInsuranceNumber("012345678")).toBe(false); // 9 số
    expect(isValidInsuranceNumber("01234567890")).toBe(false); // 11 số
    expect(isValidInsuranceNumber("HN0010123456789")).toBe(false); // mức hưởng 0
    expect(isValidInsuranceNumber("HN6010123456789")).toBe(false); // mức hưởng 6
    expect(isValidInsuranceNumber("H44010123456789")).toBe(false); // mã đối tượng phải 2 chữ
    expect(isValidInsuranceNumber("HN401012345678A")).toBe(false);
    expect(isValidInsuranceNumber("")).toBe(false);
  });
  it("chuẩn hóa bỏ khoảng trắng và gạch, chữ hoa (thẻ cũ in thành 4 ô)", () => {
    expect(normalizeInsuranceNumber("hn 4 01 0123456789")).toBe("HN4010123456789");
    expect(normalizeInsuranceNumber("HN-4-01-0123456789")).toBe("HN4010123456789");
  });
  it("mã số BHXH 10 số: thẻ mới là chính nó, thẻ cũ là 10 ký tự cuối", () => {
    expect(socialInsuranceCode("0123456789")).toBe("0123456789");
    expect(socialInsuranceCode("HN4010123456789")).toBe("0123456789");
  });
});

describe("tuổi theo tháng và người giám hộ", () => {
  it("tính tháng đủ, tính cả ngày trong tháng", () => {
    expect(ageInMonths("2020-01-15", "2026-01-15")).toBe(72);
    expect(ageInMonths("2020-01-15", "2026-01-14")).toBe(71);
    expect(ageInMonths("2020-01-31", "2026-02-28")).toBe(72); // 6 năm 1 tháng trừ ngày chưa đủ (28 < 31)
    expect(ageInMonths("2026-06-01", "2026-06-01")).toBe(0);
  });
  it("dưới 72 tháng thì cần người giám hộ, từ đúng 72 tháng thì không", () => {
    expect(needsGuardian("2020-01-15", "2026-01-14")).toBe(true);
    expect(needsGuardian("2020-01-15", "2026-01-15")).toBe(false);
    expect(needsGuardian("2024-05-01", "2026-11-11")).toBe(true);
    expect(needsGuardian("1990-08-15", "2026-11-11")).toBe(false);
  });
});
