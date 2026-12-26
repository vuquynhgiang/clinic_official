import type { PrismaClient } from "@/generated/prisma/client";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { isFeatureEnabled } from "@/server/entitlement/feature-flags";

export const FEATURE_FLAG_INVENTORY = "ALLOW_INVENTORY";

/**
 * Có hiện menu Kho và Quầy dược không (ADR D58 của EcosystemClinic). Gói có cờ kho thì hiện. Gói không có cờ (hạ gói) thì chỉ hiện khi
 * phòng khám đã có dữ liệu kho: khi đó vẫn xem được tồn, phiếu cũ và hủy được phiếu bán, còn việc mới bị chặn theo quyền.
 */
export async function isInventoryVisible(prisma: Pick<PrismaClient, "inventoryLedger">, state: EntitlementState): Promise<boolean> {
  if (isFeatureEnabled(state, FEATURE_FLAG_INVENTORY)) return true;
  return (await prisma.inventoryLedger.findFirst({ select: { id: true } })) !== null;
}
