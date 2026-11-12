/**
 * Đơn vị cơ sở của thuốc (đơn vị mua/bán, vd Hộp, Vỉ, Chai). Mã Prisma ↔ nhãn tiếng Việt dùng chung cho API, repository và giao diện.
 * Tồn kho, giá bán và dòng toa đếm theo đơn vị nhỏ nhất; hệ số quy đổi chỉ để tính giá mua/bán. "Cái" là đơn vị lẻ nên quy đổi luôn bằng 1.
 */
export const MEDICINE_BASE_UNITS = [
  { code: "BOX", label: "Hộp" },
  { code: "PIECE", label: "Cái" },
  { code: "TABLET", label: "Viên" },
  { code: "SACHET", label: "Gói" },
  { code: "BOTTLE", label: "Chai" },
  { code: "VIAL", label: "Lọ" },
  { code: "AMPOULE", label: "Ống" },
  { code: "TUBE", label: "Tuýp" },
  { code: "BLISTER", label: "Vỉ" },
  { code: "SYRINGE", label: "Ống tiêm" },
  { code: "BAG", label: "Túi" },
  { code: "STRIP", label: "Miếng" },
  { code: "HERBAL_DOSE", label: "Thang" },
] as const;

export type MedicineBaseUnitCode = (typeof MEDICINE_BASE_UNITS)[number]["code"];
export type MedicineBaseUnitLabel = (typeof MEDICINE_BASE_UNITS)[number]["label"];

export const MEDICINE_BASE_UNIT_LABELS = MEDICINE_BASE_UNITS.map((unit) => unit.label) as [MedicineBaseUnitLabel, ...MedicineBaseUnitLabel[]];
export const UNIT_LABEL_BY_CODE = Object.fromEntries(MEDICINE_BASE_UNITS.map((unit) => [unit.code, unit.label])) as Record<MedicineBaseUnitCode, MedicineBaseUnitLabel>;
export const UNIT_CODE_BY_LABEL = Object.fromEntries(MEDICINE_BASE_UNITS.map((unit) => [unit.label, unit.code])) as Record<MedicineBaseUnitLabel, MedicineBaseUnitCode>;

/** Đơn vị lẻ: hệ số quy đổi bắt buộc bằng 1. */
export const SINGLE_BASE_UNIT: MedicineBaseUnitLabel = "Cái";
