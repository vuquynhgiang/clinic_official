import { ZONE_INFO, type ZoneType } from "./storage-rules";

/** Vị trí kho dùng trong các ô chọn: kèm chi nhánh, kho, khu vực để phân biệt khi có nhiều kho. Vị trí cũ chưa gắn khu vực thì chỉ có mã. */
export type LocationOption = {
  id: string;
  code: string;
  active: boolean;
  level: number;
  /** Tên kho (bản chép trên vị trí). */
  warehouse: string;
  shelfCode: string;
  branchName: string | null;
  zoneCode: string | null;
  zoneType: ZoneType | null;
  positionCode: string | null;
};

export function locationLabel(location: Pick<LocationOption, "code" | "level" | "zoneType" | "active">): string {
  const zone = location.zoneType ? ZONE_INFO[location.zoneType]?.label : null;
  return `${zone ? `${location.code} · ${zone}` : `Tầng ${location.level} · ${location.code}`}${location.active ? "" : " (Ngừng)"}`;
}

/** Nhóm theo "Chi nhánh › Kho" cho antd Select (`options`). `disabled` cho phép khóa từng vị trí (vd. trùng vị trí nguồn). */
export function locationSelectOptions(locations: LocationOption[], disabled?: (location: LocationOption) => boolean): Array<{ label: string; options: Array<{ value: string; label: string; disabled?: boolean }> }> {
  const groups = new Map<string, Array<{ value: string; label: string; disabled?: boolean }>>();
  for (const location of locations) {
    const group = `${location.branchName ? `${location.branchName} › ` : ""}${location.warehouse}`;
    groups.set(group, [...(groups.get(group) ?? []), { value: location.id, label: locationLabel(location), ...(disabled?.(location) ? { disabled: true } : {}) }]);
  }
  return [...groups.entries()].map(([label, options]) => ({ label, options }));
}
