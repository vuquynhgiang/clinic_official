import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { LocationOption } from "@/shared/location-option";
import type { ZoneType } from "@/shared/storage-rules";
import { LOCATION_ZONE_SELECT, zoneOfLocation } from "./location-zone";

/** Vị trí cho các ô chọn ở màn kho (mặc định chỉ vị trí đang hoạt động), kèm chi nhánh, kho, khu vực. */
export async function loadLocationOptions(client: Pick<PrismaClient, "location">, where: Prisma.LocationWhereInput = { active: true }): Promise<LocationOption[]> {
  const rows = await client.location.findMany({
    where, orderBy: [{ warehouse: "asc" }, { code: "asc" }],
    select: { id: true, code: true, active: true, level: true, warehouse: true, shelfCode: true, positionCode: true, warehouseRef: { select: { branch: { select: { name: true } } } }, ...LOCATION_ZONE_SELECT },
  });
  return rows.map((row) => {
    const zone = zoneOfLocation(row);
    return { id: row.id, code: row.code, active: row.active, level: row.level, warehouse: row.warehouse, shelfCode: row.shelfCode, positionCode: row.positionCode, branchName: row.warehouseRef?.branch.name ?? null, zoneCode: zone?.code ?? null, zoneType: (zone?.zoneType as ZoneType | null | undefined) ?? null };
  });
}
