import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { acknowledgeInventoryAlert, listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { InventoryAlertDomainError } from "@/server/inventory/domain/inventory-alert-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof InventoryAlertDomainError) return domainErrorResponse(error);
  return internalErrorResponse("inventory_alerts_unhandled_error", error, "Không thể tải cảnh báo tồn kho.");
}

async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await listInventoryAlerts(new PrismaInventoryAlertRepository(getPrismaClient()), doctor.id);
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await acknowledgeInventoryAlert(input, new PrismaInventoryAlertRepository(getPrismaClient()), doctor.id);
    return Response.json({ acknowledged: result });
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
export const POST = guardRoute("stock.view", postHandler, { redactCost: true });
