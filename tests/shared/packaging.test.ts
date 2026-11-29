import { describe, expect, it } from "vitest";
import { suggestConversion } from "@/shared/packaging";

/** Quy cách lấy từ dữ liệu công bố của Cục QLD (file mẫu 50 thuốc). */
describe("gợi ý quy đổi từ quy cách đóng gói", () => {
  it.each([
    ["Hộp 10 vỉ x 10 viên", "Hộp", 100],
    ["Hộp  10 vỉ x 10 Viên; Hộp  20 vỉ x 10 viên", "Hộp", 100],
    ["Hộp  2 vỉ x 10 viên, hộp  3 vỉ x 10 viên", "Hộp", 20],
    ["Hộp 1 túi x 3 vỉ x 10 viên, hộp 1 túi x 10 vỉ x 10 viên", "Hộp", 30],
    ["Hộp 1 lọ x 30 viên", "Hộp", 30],
    ["Hộp 03 vỉ x 10 viên", "Hộp", 30],
    ["Hộp 10 gói x 1,2g; hộp 20 gói x 1,2g", "Hộp", 10],
    ["Hộp 24 Gói x 1,5 gam", "Hộp", 24],
    ["Hộp 20 ống x 5ml, hộp 30 ống x 5ml", "Hộp", 20],
    ["Hộp 01 chai x 60 ml, kèm cốc đong phân liều", "Hộp", 1],
    ["Hộp 1 chai x 24,1g bột pha thành 80ml hỗn dịch và 1 muỗng đong (5ml)", "Hộp", 1],
    ["Hộp 1 lọ và 1 ống Natri clorid 5ml", "Hộp", 1],
    ["Hộp 1 lọ 1,2g", "Hộp", 1],
    ["Chai 100 viên", "Chai", 100],
    ["Lọ 30 viên", "Lọ", 30],
  ])("%s → %s × %i", (packaging, unitBase, conversionUnit) => {
    expect(suggestConversion(packaging)).toMatchObject({ unitBase, conversionUnit });
  });

  it.each([
    "Hộp  3 vỉ, 5 vỉ, 10 vỉ x 10 viên nang mềm", // dừng ở vỉ: chưa biết số viên
    "Hộp 1 lọ, Hộp 10 lọ".replace("1 lọ", "lọ"), // không có số
    "Thùng 10 hộp",
    "",
    null,
  ])("không chắc thì không gợi ý: %s", (packaging) => {
    expect(suggestConversion(packaging)).toBeNull();
  });
});
