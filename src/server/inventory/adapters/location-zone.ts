/** Khu vực (ZONE) của một vị trí: đi ngược cây tầng → kệ → dãy → khu vực. Vị trí cũ chưa gắn cây thì không có khu (coi như không bị ràng buộc). */
export const LOCATION_ZONE_SELECT = {
  levelNode: { select: { parent: { select: { parent: { select: { parent: { select: { id: true, code: true, zoneType: true, active: true } } } } } } } },
} as const;

type ZoneNode = { id: string; code: string; zoneType: string | null; active: boolean } | null;
export type LocationWithZone = { levelNode: { parent: { parent: { parent: ZoneNode } | null } | null } | null };

export function zoneOfLocation(location: LocationWithZone): ZoneNode {
  return location.levelNode?.parent?.parent?.parent ?? null;
}
