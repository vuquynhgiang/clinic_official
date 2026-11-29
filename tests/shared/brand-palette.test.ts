import { describe, expect, it } from "vitest";
import { brandCss, brandPalette, isBrandColor } from "@/shared/brand-palette";

describe("màu chủ đạo theo phòng khám", () => {
  it("không chọn màu thì không ghi đè gì (giữ bảng màu mặc định)", () => {
    expect(brandCss(null)).toBe("");
    expect(brandCss("red")).toBe("");
  });

  it("sinh token cho cả giao diện sáng và tối từ một màu", () => {
    const css = brandCss("#1677ff");
    expect(css).toMatch(/^:root\{--primary:#1677ff;--primary-dark:#[0-9a-f]{6};--primary-tint:#[0-9a-f]{6};--ring:#1677ff;\}\[data-theme="dark"\]\{--primary:#[0-9a-f]{6};/);
    const { light, dark } = brandPalette("#1677ff");
    const lightness = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (Math.max(r, g, b) + Math.min(r, g, b)) / 510; };
    expect(lightness(light.primaryDark)).toBeLessThan(lightness(light.primary)); // chữ liên kết đậm hơn
    expect(lightness(light.primaryTint)).toBeGreaterThan(0.85); // nền nhạt
    expect(lightness(dark.primaryTint)).toBeLessThan(0.3); // nền nhạt của giao diện tối là tông tối
    expect(lightness(dark.primary)).toBeGreaterThanOrEqual(lightness(light.primary)); // tối thì sáng hơn để đủ tương phản
  });

  it("chỉ nhận #rrggbb chữ thường", () => {
    expect(isBrandColor("#0e8a7b")).toBe(true);
    expect(isBrandColor("#0E8A7B")).toBe(false);
    expect(isBrandColor("#fff")).toBe(false);
  });
});
