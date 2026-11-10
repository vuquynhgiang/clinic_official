import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { PARACLINICAL_FLAG } from "@/shared/workflow";
import { isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { forbiddenResponse } from "@/server/authz/guards";
import type { OrderRecord } from "@/server/clinical/adapters/prisma-paraclinical-repository";

/** Chặng Cận lâm sàng chưa chạy thì mọi thao tác ghi bị từ chối: gói tắt cờ thì 403 ERR_PLAN_UPGRADE_REQUIRED, chưa bật chặng thì 409. null = cho qua. */
export async function paraclinicalGate(): Promise<Response | null> {
  const state = await getEntitlementState();
  if (state.entitlement?.flags[PARACLINICAL_FLAG] === false) return forbiddenResponse("DENIED_PLAN");
  if (!(await isParaclinicalStageActive(getPrismaClient(), state))) return Response.json({ error: { code: "CONFLICT", message: "Chặng Cận lâm sàng chưa được bật trong quy trình khám." } }, { status: 409 });
  return null;
}

export const serializeOrder = (order: OrderRecord) => ({
  ...order, orderedAt: order.orderedAt.toISOString(), startedAt: order.startedAt?.toISOString() ?? null, resultedAt: order.resultedAt?.toISOString() ?? null, cancelledAt: order.cancelledAt?.toISOString() ?? null,
});
