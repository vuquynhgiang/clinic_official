/**
 * Danh mục vùng cơ thể để đánh dấu vị trí trên phiếu khám (khớp, cột sống, bụng 9 vùng).
 * Danh mục cố định trong code: mã vùng là khóa lưu vào DB nên không được đổi nghĩa hay xóa mã đã dùng.
 */
export const BODY_SIDES = ["LEFT", "RIGHT", "NONE"] as const;
export type BodySide = (typeof BODY_SIDES)[number];

export type BodyRegionGroup = "UPPER_LIMB" | "LOWER_LIMB" | "SPINE" | "ABDOMEN" | "OTHER";

export type BodyRegion = {
  code: string;
  label: string;
  group: BodyRegionGroup;
  /** Vùng có hai bên (khớp): phải chọn LEFT hoặc RIGHT. Vùng không chia bên dùng NONE. */
  sided: boolean;
};

export const BODY_REGION_GROUP_LABELS: Record<BodyRegionGroup, string> = {
  UPPER_LIMB: "Chi trên",
  LOWER_LIMB: "Chi dưới",
  SPINE: "Cột sống",
  ABDOMEN: "Bụng (9 vùng)",
  OTHER: "Khác",
};

export const BODY_REGIONS: readonly BodyRegion[] = [
  { code: "SHOULDER", label: "Vai", group: "UPPER_LIMB", sided: true },
  { code: "ELBOW", label: "Khuỷu", group: "UPPER_LIMB", sided: true },
  { code: "WRIST", label: "Cổ tay", group: "UPPER_LIMB", sided: true },
  { code: "HAND", label: "Bàn tay/ngón", group: "UPPER_LIMB", sided: true },
  { code: "HIP", label: "Háng", group: "LOWER_LIMB", sided: true },
  { code: "KNEE", label: "Gối", group: "LOWER_LIMB", sided: true },
  { code: "ANKLE", label: "Cổ chân", group: "LOWER_LIMB", sided: true },
  { code: "FOOT", label: "Bàn chân/ngón", group: "LOWER_LIMB", sided: true },
  { code: "CERVICAL_SPINE", label: "Cột sống cổ", group: "SPINE", sided: false },
  { code: "THORACIC_SPINE", label: "Cột sống ngực", group: "SPINE", sided: false },
  { code: "LUMBAR_SPINE", label: "Cột sống thắt lưng", group: "SPINE", sided: false },
  { code: "SACRAL_SPINE", label: "Cùng - cụt", group: "SPINE", sided: false },
  // Bụng chia 9 vùng: tên đã chứa phải/trái nên không dùng cột "bên".
  { code: "ABD_RIGHT_HYPOCHONDRIAC", label: "Hạ sườn phải", group: "ABDOMEN", sided: false },
  { code: "ABD_EPIGASTRIC", label: "Thượng vị", group: "ABDOMEN", sided: false },
  { code: "ABD_LEFT_HYPOCHONDRIAC", label: "Hạ sườn trái", group: "ABDOMEN", sided: false },
  { code: "ABD_RIGHT_LUMBAR", label: "Hông lưng phải", group: "ABDOMEN", sided: false },
  { code: "ABD_UMBILICAL", label: "Quanh rốn", group: "ABDOMEN", sided: false },
  { code: "ABD_LEFT_LUMBAR", label: "Hông lưng trái", group: "ABDOMEN", sided: false },
  { code: "ABD_RIGHT_ILIAC", label: "Hố chậu phải", group: "ABDOMEN", sided: false },
  { code: "ABD_HYPOGASTRIC", label: "Hạ vị", group: "ABDOMEN", sided: false },
  { code: "ABD_LEFT_ILIAC", label: "Hố chậu trái", group: "ABDOMEN", sided: false },
  { code: "HEAD_NECK", label: "Đầu - cổ (tuyến giáp...)", group: "OTHER", sided: false },
  { code: "CHEST", label: "Ngực", group: "OTHER", sided: false },
  { code: "OTHER", label: "Vùng khác", group: "OTHER", sided: false },
];

const regionByCode = new Map(BODY_REGIONS.map((region, index) => [region.code, { region, index }]));
const sideOrder: Record<BodySide, number> = { LEFT: 0, RIGHT: 1, NONE: 2 };

export type BodySiteValue = { regionCode: string; side: BodySide };

export function bodyRegionByCode(code: string): BodyRegion | undefined {
  return regionByCode.get(code)?.region;
}

/** Trả thông báo lỗi tiếng Việt nếu vị trí không hợp lệ so với danh mục, ngược lại null. */
export function validateBodySite(site: BodySiteValue): string | null {
  const region = bodyRegionByCode(site.regionCode);
  if (!region) return `Vùng cơ thể "${site.regionCode}" không có trong danh mục.`;
  if (region.sided && site.side === "NONE") return `${region.label} cần chọn bên trái hoặc phải.`;
  if (!region.sided && site.side !== "NONE") return `${region.label} không chia trái/phải.`;
  return null;
}

/** Sắp theo thứ tự danh mục rồi theo bên, bỏ trùng; dùng để lưu và so sánh ổn định. */
export function normalizeBodySites(sites: readonly BodySiteValue[]): BodySiteValue[] {
  const unique = new Map(sites.map((site) => [`${site.regionCode}:${site.side}`, site]));
  return [...unique.values()].sort((a, b) => {
    const indexA = regionByCode.get(a.regionCode)?.index ?? Number.MAX_SAFE_INTEGER;
    const indexB = regionByCode.get(b.regionCode)?.index ?? Number.MAX_SAFE_INTEGER;
    return indexA - indexB || sideOrder[a.side] - sideOrder[b.side];
  });
}

export function bodySiteLabel(site: BodySiteValue): string {
  const region = bodyRegionByCode(site.regionCode);
  if (!region) return site.regionCode;
  return region.sided ? `${region.label} ${site.side === "LEFT" ? "trái" : "phải"}` : region.label;
}
