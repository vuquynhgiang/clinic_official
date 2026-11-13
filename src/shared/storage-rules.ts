/** Quy tắc kho theo GPP, dùng chung cho server và UI. Điều kiện bảo quản và quyền xuất bán suy ra từ loại khu vực, không lưu riêng. */
export const STORAGE_CONDITIONS = ["NORMAL", "COOL", "COLD"] as const;
export type StorageCondition = (typeof STORAGE_CONDITIONS)[number];

/** Khoảng nhiệt độ (°C) theo GPP cho từng điều kiện bảo quản; độ ẩm tương đối tối đa 75%. */
export const CONDITION_INFO: Record<StorageCondition, { label: string; minC: number; maxC: number }> = {
  NORMAL: { label: "Thường (15-30°C)", minC: 15, maxC: 30 },
  COOL: { label: "Mát (8-15°C)", minC: 8, maxC: 15 },
  COLD: { label: "Lạnh (2-8°C)", minC: 2, maxC: 8 },
};
export const MAX_HUMIDITY_PCT = 75;

export const ZONE_TYPES = ["GENERAL", "COOL", "COLD", "QUARANTINE", "RETURNED", "RECALL", "CONTROLLED", "TOXIC"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

/**
 * `condition`: điều kiện nhiệt độ của khu (khu biệt trữ/trả về/thu hồi chỉ giữ tạm nên nhận mọi thuốc, `null`).
 * `sellable`: false thì không xuất bán/cấp phát từ khu này (chuyển kho đi chỗ khác vẫn được).
 */
export const ZONE_INFO: Record<ZoneType, { label: string; condition: StorageCondition | null; sellable: boolean; hint: string }> = {
  GENERAL: { label: "Khu thường", condition: "NORMAL", sellable: true, hint: "Bảo quản 15-30°C" },
  COOL: { label: "Khu mát", condition: "COOL", sellable: true, hint: "Bảo quản 8-15°C" },
  COLD: { label: "Khu lạnh", condition: "COLD", sellable: true, hint: "Bảo quản 2-8°C" },
  QUARANTINE: { label: "Khu biệt trữ", condition: null, sellable: false, hint: "Hàng chờ kiểm nghiệm/xử lý, không xuất bán" },
  RETURNED: { label: "Khu hàng trả về", condition: null, sellable: false, hint: "Hàng khách trả, chờ đánh giá" },
  RECALL: { label: "Khu thu hồi/hủy", condition: null, sellable: false, hint: "Thuốc thu hồi, hết hạn hoặc chờ tiêu hủy" },
  CONTROLLED: { label: "Khu kiểm soát đặc biệt", condition: "NORMAL", sellable: true, hint: "Gây nghiện, hướng thần, tiền chất" },
  TOXIC: { label: "Khu thuốc độc", condition: "NORMAL", sellable: true, hint: "Thuốc độc, bảo quản riêng" },
};

export const NODE_KINDS = ["ZONE", "AISLE", "SHELF", "LEVEL"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export const NODE_LABEL: Record<NodeKind | "POSITION", string> = { ZONE: "Khu vực", AISLE: "Dãy", SHELF: "Kệ", LEVEL: "Tầng", POSITION: "Vị trí" };
/** Cấp con hợp lệ của từng cấp: kho → khu vực → dãy → kệ → tầng → vị trí. */
export const CHILD_KIND: Record<NodeKind, NodeKind | "POSITION"> = { ZONE: "AISLE", AISLE: "SHELF", SHELF: "LEVEL", LEVEL: "POSITION" };

export const isSellableZone = (zoneType: string | null | undefined): boolean => !zoneType || (ZONE_INFO[zoneType as ZoneType]?.sellable ?? true);

/** Thuốc có điều kiện `medicine` được nhập vào khu loại `zoneType` không. Khu giữ tạm nhận mọi thuốc; khu nhiệt độ phải khớp điều kiện của thuốc. */
export function zoneAcceptsMedicine(zoneType: string | null | undefined, medicine: StorageCondition): boolean {
  if (!zoneType) return true;
  const zone = ZONE_INFO[zoneType as ZoneType];
  if (!zone || zone.condition === null) return true;
  return zone.condition === medicine;
}

/** Điều kiện nhiệt độ của một khu để đối chiếu nhật ký đo; khu giữ tạm dùng ngưỡng thường. */
export const zoneCondition = (zoneType: string | null | undefined): StorageCondition => ZONE_INFO[zoneType as ZoneType]?.condition ?? "NORMAL";

export type ClimateVerdict = { temperatureOk: boolean | null; humidityOk: boolean | null };
export function judgeClimate(zoneType: string | null | undefined, temperatureC: number | null, humidityPct: number | null): ClimateVerdict {
  const range = CONDITION_INFO[zoneCondition(zoneType)];
  return {
    temperatureOk: temperatureC === null ? null : temperatureC >= range.minC && temperatureC <= range.maxC,
    humidityOk: humidityPct === null ? null : humidityPct <= MAX_HUMIDITY_PCT,
  };
}
