/**
 * Màu chủ đạo theo phòng khám. Từ một màu (#rrggbb) sinh bộ token giao diện sáng và tối, ghi đè --primary, --primary-dark,
 * --primary-tint, --ring trong globals.css. Không chọn màu = giữ nguyên bảng màu mặc định TH Clinic (teal).
 */
export const DEFAULT_BRAND_COLOR = "#0e8a7b";

/** Gợi ý nhanh; vẫn chọn được màu bất kỳ. */
export const BRAND_PRESETS: ReadonlyArray<{ color: string; label: string }> = [
  { color: "#0e8a7b", label: "Xanh ngọc (mặc định)" },
  { color: "#1677ff", label: "Xanh dương" },
  { color: "#2f9e44", label: "Xanh lá" },
  { color: "#7048e8", label: "Tím" },
  { color: "#d9480f", label: "Cam" },
  { color: "#c2255c", label: "Hồng" },
];

export const isBrandColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
export const normalizeBrandColor = (value: string) => value.trim().toLowerCase();

type Hsl = { h: number; s: number; l: number };
function toHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s, l };
}
function toHex({ h, s, l }: Hsl): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const clamp = (value: number) => Math.min(0.95, Math.max(0.05, value));
const withL = (hsl: Hsl, l: number, s = hsl.s): string => toHex({ ...hsl, s: Math.min(1, s), l: clamp(l) });

export type BrandTokens = { primary: string; primaryDark: string; primaryTint: string; ring: string };
export type BrandPalette = { light: BrandTokens; dark: BrandTokens };

/** Bảng màu sáng/tối từ một màu chủ đạo (cùng vai trò với bảng mặc định: nút/viền, chữ liên kết, nền nhạt). */
export function brandPalette(color: string): BrandPalette {
  const base = toHsl(color);
  const light = { primary: color, primaryDark: withL(base, base.l - 0.08), primaryTint: withL(base, 0.94, base.s * 0.6), ring: color };
  const darkPrimary = withL(base, Math.max(base.l + 0.12, 0.45));
  const dark = { primary: darkPrimary, primaryDark: withL(base, 0.66, base.s * 0.6), primaryTint: withL(base, 0.2, base.s * 0.55), ring: darkPrimary };
  return { light, dark };
}

/** CSS ghi đè token theo cả hai giao diện; chuỗi rỗng khi dùng màu mặc định. */
export function brandCss(color: string | null): string {
  if (!color || !isBrandColor(color)) return "";
  const { light, dark } = brandPalette(color);
  const block = (t: BrandTokens) => `--primary:${t.primary};--primary-dark:${t.primaryDark};--primary-tint:${t.primaryTint};--ring:${t.ring};`;
  return `:root{${block(light)}}[data-theme="dark"]{${block(dark)}}`;
}
