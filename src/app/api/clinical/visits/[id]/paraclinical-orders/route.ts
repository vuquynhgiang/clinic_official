import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { PrismaParaclinicalRepository } from "@/server/clinical/adapters/prisma-paraclinical-repository";
import { parseOrderInput, parseParaclinicalId, parseParaclinicalKey, ParaclinicalDomainError } from "@/server/clinical/domain/paraclinical-command";
import { isParaclinicalStageActive, isPrepayActive } from "@/server/settings/application/settings-service";
import { prepaySituation } from "@/server/clinical/adapters/prisma-payment-repository";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, guardRoute } from "@/server/authz/guards";
import { visitAccessFor } from "@/server/authz/visit-access";
import { paraclinicalGate, serializeOrder } from "../../../paraclinical/gate";

export const runtime = "nodejs";

/**
 * Chỉ định cận lâm sàng của lượt khám. Luôn trả các chỉ định đã có, kể cả khi chặng không chạy hoặc gói mất cờ (D54: dữ liệu cũ vẫn xem được);
 * `active: false` thì giao diện chỉ cho xem và hủy chỉ định chưa có kết quả, không chỉ định hay thực hiện mới.
 */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const visitId = parseParaclinicalId((await context.params).id);
    const prisma = getPrismaClient();
    const active = await isParaclinicalStageActive(prisma, await getEntitlementState());
    const orders = await new PrismaParaclinicalRepository(prisma).listOrders(visitId);
    // Giá thuộc nhóm Chi phí: chỉ người xem chi phí hoặc người chỉ định mới thấy; người thực hiện chỉ cần biết dịch vụ.
    const showPrice = (await visitAccessFor(doctor, "GET /api/clinical/visits/:id/paraclinical-orders")).billing || await canNow(doctor, "paraclinical.order");
    return Response.json({ active, orders: orders.map((order) => ({ ...serializeOrder(order), price: showPrice ? order.price : null })), prepay: await prepaySituation(prisma, visitId) });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_orders_list_unhandled_error", error, "Không thể tải chỉ định cận lâm sàng.");
  }
}

/** Chỉ định một dịch vụ cho lượt khám nháp. Body { serviceId }; header Idempotency-Key bắt buộc. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const denied = await paraclinicalGate();
    if (denied) return denied;
    const visitId = parseParaclinicalId((await context.params).id);
    const key = parseParaclinicalKey(request.headers.get("idempotency-key"));
    const { serviceId, clinicalNote } = parseOrderInput(await request.json().catch(() => null));
    const prisma = getPrismaClient();
    const result = await new PrismaParaclinicalRepository(prisma).createOrder(visitId, serviceId, doctor.id, key, { prepayActive: await isPrepayActive(prisma, await getEntitlementState()), clinicalNote });
    return Response.json({ item: serializeOrder(result.order) }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof ParaclinicalDomainError) return domainErrorResponse(error);
    return internalErrorResponse("paraclinical_order_create_unhandled_error", error, "Không thể chỉ định cận lâm sàng.");
  }
}

export const GET = guardRoute("paraclinical.view", getHandler);
export const POST = guardRoute("paraclinical.order", postHandler);
