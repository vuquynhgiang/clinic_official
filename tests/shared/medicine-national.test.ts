import { describe, expect, it } from "vitest";
import { isValidRegistrationNumber, medicineNationalGaps, normalizeRegistrationNumber } from "../../src/shared/medicine-national";

describe("số đăng ký lưu hành", () => {
  it("chấp nhận dạng cũ và dạng 12 chữ số, chuẩn hóa chữ hoa và bỏ khoảng trắng", () => {
    for (const value of ["VD-12345-19", "VN-12345-19", "VN2-123-13", "QLĐB-123-12", "GC-123-12", "893110123456"]) expect(isValidRegistrationNumber(normalizeRegistrationNumber(value))).toBe(true);
    expect(normalizeRegistrationNumber(" vd 12345 19 ")).toBe("VD1234519");
  });
  it("từ chối quá ngắn, quá 20 ký tự, ký tự lạ", () => {
    for (const value of ["", "V", "VD", "X".repeat(21), "VD_12345", "VD 12345!"]) expect(isValidRegistrationNumber(normalizeRegistrationNumber(value))).toBe(false);
  });
});

describe("dữ liệu còn thiếu cho đơn thuốc quốc gia", () => {
  const base = { medicineType: "Thuốc uống", registrationNumber: "VD-1-19", activeIngredient: "Paracetamol", prescribingUnit: "Viên" };
  it("đủ thì không thiếu gì; thiếu thì liệt kê số đăng ký, hoạt chất, đơn vị kê đơn", () => {
    expect(medicineNationalGaps(base)).toEqual([]);
    expect(medicineNationalGaps({ ...base, registrationNumber: null, prescribingUnit: " " })).toEqual(["số đăng ký", "đơn vị kê đơn"]);
    expect(medicineNationalGaps({ ...base, activeIngredient: null })).toEqual(["hoạt chất"]);
  });
  it("dụng cụ y tế không tính vì không đưa vào đơn thuốc", () => {
    expect(medicineNationalGaps({ medicineType: "Dụng cụ y tế", registrationNumber: null, activeIngredient: null, prescribingUnit: null })).toEqual([]);
  });
});
