import { MEDICINE_BASE_UNIT_LABELS, type MedicineBaseUnitLabel } from "./medicine-units";

/**
 * Gợi ý đơn vị cơ sở và số quy đổi từ quy cách đóng gói của danh mục thuốc quốc gia, vd "Hộp 10 vỉ x 10 viên" -> Hộp, 100.
 * Số quy đổi = số đơn vị nhỏ nhất đếm được trong một đơn vị cơ sở (viên, gói, ống...); dừng ở đơn vị đo (ml, g) vì thuốc lỏng
 * bán theo chai/lọ chứ không theo ml. Nhiều quy cách (phân cách bởi ";" hoặc ", ") thì lấy quy cách đầu; phần phụ
 * kiện sau "và"/"kèm"/"(" bị bỏ. Dừng ở vỉ/túi/hộp (vd "Hộp 3 vỉ") là chưa biết số viên: trả null. Không chắc thì trả null:
 * chỉ là gợi ý, người dùng vẫn sửa được.
 */
const MEASURE = /^(ml|l|lit|lít|g|gam|gram|mg|mcg|µg|kg|iu|ui)$/i;
const ALIASES: Record<string, MedicineBaseUnitLabel> = { "vien": "Viên", "goi": "Gói", "chai": "Chai", "lo": "Lọ", "ong": "Ống", "tuyp": "Tuýp", "vi": "Vỉ", "hop": "Hộp", "tui": "Túi", "mieng": "Miếng", "cai": "Cái", "thang": "Thang", "binh": "Chai" };
const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
const unitOf = (word: string): MedicineBaseUnitLabel | null => {
  const key = fold(word);
  if (key === "ong tiem") return "Ống tiêm";
  return ALIASES[key] ?? (MEDICINE_BASE_UNIT_LABELS as readonly string[]).find((label) => fold(label) === key) as MedicineBaseUnitLabel ?? null;
};

const CONTAINERS = new Set<MedicineBaseUnitLabel>(["Vỉ", "Túi", "Hộp"]);

/** prescribingUnit: đơn vị nhỏ nhất đếm được trong quy cách (Viên, Gói, Ống, Chai...), gợi ý cho "Đơn vị kê đơn". */
export type ConversionSuggestion = { unitBase: MedicineBaseUnitLabel; conversionUnit: number; prescribingUnit: MedicineBaseUnitLabel };

export function suggestConversion(packaging: string | null | undefined): ConversionSuggestion | null {
  const first = (packaging ?? "").split(/[;\n]|,\s+/u)[0]?.split(/\s+(?:và|kèm)\s|\(/u)[0]?.trim();
  if (!first) return null;
  // "Hộp 10 vỉ x 10 viên", "Hộp 1 chai 60 ml", "Hộp 10 gói x 3g", "Chai 100 viên"
  const outer = /^(\p{L}+(?:\s+tiêm)?)(?=[\s\d]|$)/u.exec(first);
  const unitBase = outer ? unitOf(outer[1]) : null;
  if (!unitBase) return null;
  const rest = first.slice(outer![0].length);
  let conversion = 1;
  let counted: MedicineBaseUnitLabel | null = null;
  for (const match of rest.matchAll(/(\d+(?:[.,]\d+)?)\s*([\p{L}µ]+)/gu)) {
    const amount = Number(match[1].replace(",", "."));
    if (MEASURE.test(match[2])) break; // đơn vị đo: dừng, không nhân
    const unit = unitOf(match[2]);
    if (!unit || !Number.isInteger(amount) || amount <= 0) break;
    conversion *= amount;
    counted = unit;
  }
  if (!counted || CONTAINERS.has(counted)) return null;
  // Đơn vị lẻ "Cái" luôn quy đổi bằng 1 (quy tắc của danh mục thuốc).
  return { unitBase, conversionUnit: unitBase === "Cái" ? 1 : conversion, prescribingUnit: counted };
}
