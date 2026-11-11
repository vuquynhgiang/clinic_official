import { describe, expect, it } from "vitest";
import { parseCsv } from "../../src/shared/csv";

describe("parseCsv", () => {
  it("đọc dấu phẩy, chấm phẩy và tab; bỏ BOM và dòng trống", () => {
    expect(parseCsv("﻿Mã,Tên\nJ00,Viêm mũi họng cấp\n\nJ01,Viêm xoang cấp\n")).toEqual([["Mã", "Tên"], ["J00", "Viêm mũi họng cấp"], ["J01", "Viêm xoang cấp"]]);
    expect(parseCsv("Mã;Tên\r\nJ00;Viêm mũi họng cấp\r\n")).toEqual([["Mã", "Tên"], ["J00", "Viêm mũi họng cấp"]]);
    expect(parseCsv("Mã\tTên\nJ00\tViêm")).toEqual([["Mã", "Tên"], ["J00", "Viêm"]]);
  });
  it("hiểu ô trong ngoặc kép chứa dấu phân cách, xuống dòng và ngoặc kép", () => {
    expect(parseCsv('Mã,Tên\nJ00,"Viêm, mũi ""họng"" cấp\nhai dòng"\n')).toEqual([["Mã", "Tên"], ["J00", 'Viêm, mũi "họng" cấp\nhai dòng']]);
  });
});
